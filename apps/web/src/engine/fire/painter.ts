import type { FireFile, SceneFile } from '@atlas/format';
import type { CustomRenderMethodInput } from 'maplibre-gl';
import { flat, Program, SCREEN_VERTEX, texture } from '../gl.ts';
import type { Frame } from '../layer.ts';
import { darkness } from '../sun.ts';
import { Heat, LIFE } from './heat.ts';
import { hoursOf, NEVER, upTo } from './hours.ts';
import { chance, type Model, modelOf, SIZE } from './model.ts';
import * as shader from './shaders.ts';

type Gl = WebGL2RenderingContext;

/** What can be switched on in such a scene. */
export interface FireView {
  /** The map of the days on which it burned. */
  days: boolean;
  /** Without smoke. */
  clear: boolean;
}

/** Clouds and sparks that can be told apart on a screen. More would only cost time. */
const PUFFS = 420;
const SPARKS = 500;
/** Metres that smoke drifts in a storm before nobody sees it any more. */
const DRIFT = 820;
/** Pixels to each side of a picture of clouds. */
const CLOUD = 128;

/** Draws a city that burns down, house by house. Backwards it comes back from the ashes. */
export class FirePainter {
  readonly model: Model;
  readonly #file: SceneFile;
  readonly #fire: FireFile;
  readonly #gl: Gl;
  readonly #heat: Heat;
  readonly #hours: Float32Array;
  readonly #programs: Record<
    | 'veil'
    | 'ground'
    | 'garden'
    | 'water'
    | 'house'
    | 'solid'
    | 'flame'
    | 'glow'
    | 'smoke'
    | 'spark'
    | 'place',
    Program
  >;
  readonly #shapes: Record<
    'yards' | 'gardens' | 'water' | 'houses' | 'solids' | 'fires' | 'places',
    Shape
  >;
  readonly #empty: WebGLVertexArrayObject;
  readonly #heatMap: WebGLTexture;
  readonly #fieldMap: WebGLTexture;
  readonly #cloudMap: WebGLTexture;
  readonly #first: number;
  #lit = Number.NaN;
  #days = 0;
  #smoke = 1;
  #matrix = new Float32Array(16);

  constructor(gl: Gl, file: SceneFile, fire: FireFile) {
    this.#gl = gl;
    this.#file = file;
    this.#fire = fire;
    const model = modelOf(file, fire);
    this.model = model;
    this.#heat = new Heat(fire);
    this.#hours = hoursOf(fire);
    this.#first = Math.floor((this.#hours[0] ?? 0) / 24) * 24;
    const program = (vertex: string, fragment: string) => new Program(gl, vertex, fragment);
    this.#programs = {
      veil: program(SCREEN_VERTEX, shader.VEIL_FRAGMENT),
      ground: program(shader.GROUND_VERTEX, shader.GROUND_FRAGMENT),
      garden: program(shader.GROUND_VERTEX, shader.GARDEN_FRAGMENT),
      water: program(shader.GROUND_VERTEX, shader.WATER_FRAGMENT),
      house: program(shader.HOUSE_VERTEX, shader.HOUSE_FRAGMENT),
      solid: program(shader.SOLID_VERTEX, shader.SOLID_FRAGMENT),
      flame: program(shader.FLAME_VERTEX, shader.FLAME_FRAGMENT),
      glow: program(shader.GLOW_VERTEX, shader.GLOW_FRAGMENT),
      smoke: program(shader.SMOKE_VERTEX, shader.SMOKE_FRAGMENT),
      spark: program(shader.SPARK_VERTEX, shader.SPARK_FRAGMENT),
      place: program(shader.PLACE_VERTEX, shader.PLACE_FRAGMENT),
    };
    this.#shapes = {
      yards: shape(gl, model.yards, [SIZE.ground]),
      gardens: shape(gl, model.gardens, [SIZE.ground]),
      water: shape(gl, model.water, [SIZE.ground]),
      solids: shape(gl, model.solids, [3, 3, 3]),
      houses: shape(gl, model.houses, [4, 3, 2], HOUSE),
      fires: shape(gl, sourcesOf(model, fire), [4, 2], new Float32Array()),
      places: shape(gl, model.places, [4], new Float32Array()),
    };
    this.#empty = gl.createVertexArray();
    this.#heatMap = texture(gl, gl.TEXTURE_2D, gl.LINEAR);
    this.#fieldMap = texture(gl, gl.TEXTURE_2D, gl.LINEAR);
    const { columns, minutes } = fire.field;
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RG16F,
      columns,
      minutes.length / columns,
      0,
      gl.RG,
      gl.FLOAT,
      fieldOf(fire),
    );
    this.#cloudMap = texture(gl, gl.TEXTURE_2D, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, CLOUD, CLOUD, 0, gl.RG, gl.UNSIGNED_BYTE, clouds());
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  /** Returns whether something still moves although time stands still. */
  update({ now, dt, still }: Frame, { days, clear }: FireView): boolean {
    const ease = still ? 1 : 1 - Math.exp(-dt * 4);
    this.#days += ((days ? 1 : 0) - this.#days) * ease;
    this.#smoke += ((clear ? 0 : 1) - this.#smoke) * ease;
    const changing = Math.abs(this.#days - (days ? 1 : 0)) > 0.01;
    const hour = this.#hour(now);
    const first = this.#hours[0] ?? 0;
    const last = this.#hours.at(-1) ?? 0;
    // Before the first flame and long after the last one the city lies still.
    return !still && (changing || (hour >= first && hour < last + 24 * 6));
  }

  #hour(now: number): number {
    return (now - this.#file.start) * 24;
  }

  render(
    args: CustomRenderMethodInput,
    { now, speed, ratio, wall, zoom, still }: Frame,
    fade: number,
    bearing: number,
  ): void {
    const gl = this.#gl;
    const { model } = this;
    const programs = this.#programs;
    const shapes = this.#shapes;
    const heat = this.#heat;
    const hour = this.#hour(now);
    if (!(Math.abs(hour - this.#lit) < 1 / 90)) {
      this.#lit = hour;
      heat.at(hour);
      gl.bindTexture(gl.TEXTURE_2D, this.#heatMap);
      const { columns, rows, pixels } = heat;
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA8,
        columns,
        rows,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        pixels,
      );
    }
    const matrix = local(args, model);
    this.#matrix = matrix;
    const [lon, lat] = this.#fire.origin;
    // When days fly by, day and night would only flicker.
    const blur = Math.min(1, speed / 0.5);
    // A model in the full light of noon would be nothing but grey.
    const dark = 0.28 + 0.72 * (darkness(now, lon, lat) * (1 - blur) + 0.75 * blur);
    const look = (bearing * Math.PI) / 180;
    const wind = this.#wind(hour * 60);
    const use = (name: keyof typeof programs) => {
      const program = programs[name];
      program
        .use()
        .float('u_viewport', gl.drawingBufferWidth, gl.drawingBufferHeight)
        .float('u_ratio', ratio)
        .float('u_fade', fade)
        .float('u_dark', dark)
        .float('u_time', still ? 0 : wall % 3600)
        .float('u_now', hour)
        .float('u_days', this.#days)
        .float('u_first', this.#first)
        .float('u_bounds', ...model.bounds)
        .float('u_wind', ...wind)
        .float('u_look', Math.sin(look), -Math.cos(look))
        .float('u_heatBox', heat.west, heat.north, heat.columns * heat.step, heat.rows * heat.step)
        .texture('u_heat', 0, gl.TEXTURE_2D, this.#heatMap);
      gl.uniformMatrix4fv(program.at('u_matrix'), false, matrix);
      return program;
    };
    const cover = (name: 'ground' | 'garden' | 'water', { vao, count }: Shape) => {
      const program = use(name).float('u_plate', 0);
      if (name === 'ground') this.#ground(program);
      gl.bindVertexArray(vao);
      gl.drawArrays(gl.TRIANGLES, 0, count);
    };
    const sprites = (name: 'flame' | 'glow' | 'smoke' | 'spark' | 'place', shape: Shape) => {
      gl.bindVertexArray(shape.vao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, shape.count);
      return name;
    };

    flat(gl);
    gl.bindVertexArray(this.#empty);
    use('veil');
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.#ground(use('ground').float('u_plate', 1));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    cover('ground', shapes.yards);
    cover('garden', shapes.gardens);
    cover('water', shapes.water);

    // From here on what is near covers what is behind it.
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.depthRange(0, 1);
    gl.clearDepth(1);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    use('house');
    gl.bindVertexArray(shapes.houses.vao);
    // From far away nobody sees the walls between the houses.
    gl.drawArraysInstanced(gl.TRIANGLES, 0, zoom > 14.6 ? 42 : 30, shapes.houses.count);
    use('solid');
    gl.bindVertexArray(shapes.solids.vao);
    gl.drawArrays(gl.TRIANGLES, 0, shapes.solids.count);

    gl.depthMask(false);
    const alight = upTo(this.#hours, hour) - upTo(this.#hours, hour - LIFE.out);
    const burnt = upTo(this.#hours, hour);
    if (burnt > 0 && this.#days < 0.98) {
      const share = (most: number) => Math.min(1, most / Math.max(1, alight));
      use('flame');
      sprites('flame', shapes.fires);
      gl.disable(gl.DEPTH_TEST);
      // Light adds to light.
      gl.blendFunc(gl.ONE_MINUS_DST_COLOR, gl.ONE);
      use('glow').float('u_power', 0.16 * Math.sqrt(share(300)));
      sprites('glow', shapes.fires);
      if (this.#smoke > 0.02) {
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        use('smoke')
          .float('u_share', share(PUFFS) * this.#smoke)
          .texture('u_cloud', 1, gl.TEXTURE_2D, this.#cloudMap);
        sprites('smoke', shapes.fires);
        gl.blendFunc(gl.ONE_MINUS_DST_COLOR, gl.ONE);
      }
      const spark = use('spark').float('u_share', share(SPARKS));
      for (const turn of [0, 1, 2]) {
        spark.float('u_turn', turn);
        sprites('spark', shapes.fires);
      }
    }
    gl.disable(gl.DEPTH_TEST);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    use('place');
    sprites('place', shapes.places);

    gl.bindVertexArray(null);
    // The names of the map come next, and no house should hide them.
    gl.depthMask(true);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    flat(gl);
  }

  #ground(program: Program): void {
    const { field } = this.#fire;
    const rows = field.minutes.length / field.columns;
    program
      .float('u_fieldBox', field.west, field.north, field.columns * field.step, rows * field.step)
      .texture('u_field', 1, this.#gl.TEXTURE_2D, this.#fieldMap);
  }

  /** Where the wind carries the smoke, a little more slowly turning than the words of a source. */
  #wind(minute: number): [number, number] {
    const { wind } = this.#fire;
    const TURN = 90;
    let [east, south] = [0, 0];
    for (const [i, { minute: since, from, strength }] of wind.entries()) {
      const begins = i === 0 ? 1 : smooth(since - TURN, since + TURN, minute);
      const next = wind[i + 1];
      const ends = next ? smooth(next.minute - TURN, next.minute + TURN, minute) : 0;
      const angle = (from * Math.PI) / 180;
      const much = (begins - ends) * strength * DRIFT;
      east -= Math.sin(angle) * much;
      south += Math.cos(angle) * much;
    }
    return [east, south];
  }

  /** The building at a place of the picture. Both are given in parts of it, from 0 to 1. */
  buildingAt(x: number, y: number, near: number): FireFile['buildings'][number] | null {
    const m = this.#matrix;
    const aspect = this.#gl.drawingBufferHeight / Math.max(1, this.#gl.drawingBufferWidth);
    let best = null;
    let least = near;
    for (const building of this.#fire.buildings) {
      const [east, south] = building.at;
      const at = (row: number) =>
        (m[row] ?? 0) * east +
        (m[4 + row] ?? 0) * south +
        (m[8 + row] ?? 0) * 10 +
        (m[12 + row] ?? 0);
      const w = at(3);
      if (w <= 0) continue;
      const d = Math.hypot((at(0) / w + 1) / 2 - x, ((1 - at(1) / w) / 2 - y) * aspect);
      if (d < least) [best, least] = [building, d];
    }
    return best;
  }
}

/** A house as triangles: roof, gables, then the walls that mostly touch the next house. */
const HOUSE = (() => {
  // Along the front, away from it, 0 the ground, 1 the eaves, 2 the ridge.
  const faces: [face: number, corners: [number, number, number][]][] = [
    [
      4,
      [
        [1, 1, 1],
        [1, -1, 1],
        [0, -1, 2],
        [0, 1, 2],
      ],
    ],
    [
      5,
      [
        [-1, -1, 1],
        [-1, 1, 1],
        [0, 1, 2],
        [0, -1, 2],
      ],
    ],
    [
      0,
      [
        [-1, 1, 0],
        [1, 1, 0],
        [1, 1, 1],
        [0, 1, 2],
        [-1, 1, 1],
      ],
    ],
    [
      1,
      [
        [1, -1, 0],
        [-1, -1, 0],
        [-1, -1, 1],
        [0, -1, 2],
        [1, -1, 1],
      ],
    ],
    [
      2,
      [
        [1, 1, 0],
        [1, -1, 0],
        [1, -1, 1],
        [1, 1, 1],
      ],
    ],
    [
      3,
      [
        [-1, -1, 0],
        [-1, 1, 0],
        [-1, 1, 1],
        [-1, -1, 1],
      ],
    ],
  ];
  return Float32Array.from(
    faces.flatMap(([face, corners]) =>
      corners
        .slice(2)
        .flatMap((c, i) =>
          [corners[0], corners[i + 1], c].flatMap((corner) => [...(corner ?? [0, 0, 0]), face]),
        ),
    ),
  );
})();

interface Shape {
  vao: WebGLVertexArrayObject;
  count: number;
}

/** With `corners`, each row of the data is one copy of what those corners show. */
function shape(gl: Gl, data: Float32Array, sizes: number[], corners?: Float32Array): Shape {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const fill = (values: Float32Array, parts: number[], first: number, divisor: number) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, values, gl.STATIC_DRAW);
    const row = parts.reduce((a, b) => a + b, 0);
    let offset = 0;
    for (const [i, size] of parts.entries()) {
      gl.enableVertexAttribArray(first + i);
      gl.vertexAttribPointer(first + i, size, gl.FLOAT, false, row * 4, offset);
      gl.vertexAttribDivisor(first + i, divisor);
      offset += size * 4;
    }
    return values.length / row;
  };
  const own = corners !== undefined && corners.length > 0;
  if (own) fill(corners, [4], 0, 0);
  const count = fill(data, sizes, own ? 1 : 0, corners ? 1 : 0);
  gl.bindVertexArray(null);
  return { vao, count };
}

/** Where it burns: in every house, and in several places at once where a roof is large. */
function sourcesOf({ houses }: Model, { buildings }: FireFile): Float32Array {
  const out: number[] = [];
  for (let i = 0; i < houses.length; i += SIZE.house) {
    const [x = 0, y = 0, , , , , height = 0, hour = NEVER, luck = 0] = houses.subarray(
      i,
      i + SIZE.house,
    );
    if (hour !== NEVER) out.push(x, y, height * 0.72, 1, hour, luck);
  }
  for (const { at, minute, length, facing, what } of buildings) {
    if (minute === null) continue;
    const angle = (facing * Math.PI) / 180;
    const [size, z] = what === 'cathedral' ? [3.2, 28] : [1.9, 9];
    const n = Math.max(1, Math.round(length / 14));
    for (let k = 0; k < n; k++) {
      const s = length * ((k + 0.5) / n - 0.5);
      const [x, y] = [at[0] + Math.sin(angle) * s, at[1] - Math.cos(angle) * s];
      const luck = chance(x, y);
      // A large roof does not burn everywhere at once.
      out.push(x, y, z, size, minute / 60 + luck * 0.8, luck);
    }
  }
  return Float32Array.from(out);
}

/** The hours of the ground, and beyond its edge those of the nearest ground that burned. */
function fieldOf({ field: { columns, minutes } }: FireFile): Float32Array {
  const out = new Float32Array(minutes.length * 2);
  const values = minutes.map((minute) => (minute === NEVER ? null : minute / 60));
  for (const [i, value] of values.entries()) out[i * 2 + 1] = value === null ? 0 : 1;
  for (let round = 0; round < 4; round++)
    for (const [i, value] of [...values].entries()) {
      if (value !== null) continue;
      const around = [i - 1, i + 1, i - columns, i + columns].map((j) => values[j] ?? null);
      values[i] = around.find((v) => v !== null) ?? null;
    }
  for (const [i, value] of values.entries()) out[i * 2] = value ?? 0;
  return out;
}

/** A soft pattern that repeats at its edges: its shape, and where it is thin. */
function clouds(): Uint8Array {
  const out = new Uint8Array(CLOUD * CLOUD * 2);
  const layer = (x: number, y: number, cells: number, seed: number) => {
    const [u, v] = [(x / CLOUD) * cells, (y / CLOUD) * cells];
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const [f, g] = [u - i, v - j].map((t) => t * t * (3 - 2 * t)) as [number, number];
    const at = (a: number, b: number) => chance((a % cells) * 3.1 + seed, (b % cells) * 7.7 + seed);
    return (
      (at(i, j) * (1 - f) + at(i + 1, j) * f) * (1 - g) +
      (at(i, j + 1) * (1 - f) + at(i + 1, j + 1) * f) * g
    );
  };
  for (let y = 0; y < CLOUD; y++)
    for (let x = 0; x < CLOUD; x++) {
      const sum = (seed: number) =>
        [4, 8, 16, 32].reduce((s, cells, k) => s + layer(x, y, cells, seed + k) / 2 ** (k + 1), 0);
      out[(y * CLOUD + x) * 2] = 255 * Math.min(1, sum(1.3) * 1.06);
      out[(y * CLOUD + x) * 2 + 1] = 255 * Math.min(1, sum(40.7) * 1.06);
    }
  return out;
}

/**
 * From metres around the first fire to the screen. The library hands out its matrix with all
 * digits, so the large numbers cancel out before the graphics card sees them.
 */
function local(
  args: CustomRenderMethodInput,
  { origin: [x, y], metre }: Model,
): Float32Array<ArrayBuffer> {
  const m = args.defaultProjectionData.fallbackMatrix as ArrayLike<number>;
  const at = (i: number) => m[i] ?? 0;
  return Float32Array.from({ length: 16 }, (_, i) => {
    const row = i % 4;
    if (i < 12) return (m[i] ?? 0) * metre;
    return at(row) * x + at(4 + row) * y + at(12 + row);
  });
}

const smooth = (from: number, to: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
