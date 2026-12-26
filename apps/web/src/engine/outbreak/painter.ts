import type { OutbreakFile, SceneFile } from '@atlas/format';
import type { CustomRenderMethodInput } from 'maplibre-gl';
import { flat, Program, SCREEN_VERTEX } from '../gl.ts';
import type { Frame } from '../layer.ts';
import { darkness } from '../sun.ts';
import { type Model, modelOf, SIZE } from './model.ts';
import * as shader from './shaders.ts';

type Gl = WebGL2RenderingContext;

/** Metres. No source tells how high the houses were, so all blocks have the same height. */
const ROOF = 11;
/** Metres per second at which the ways to the wells fill. */
const FILL = 42;

/** What can be switched on in such a scene. */
export interface OutbreakView {
  /** Which well is the nearest on foot. */
  ways: boolean;
}

/** Draws a quarter of a city, and in it a light for everyone who fell ill and died. */
export class OutbreakPainter {
  readonly model: Model;
  readonly #file: SceneFile;
  readonly #gl: Gl;
  readonly #veil: Program;
  readonly #plate: Program;
  readonly #way: Program;
  readonly #meet: Program;
  readonly #roof: Program;
  readonly #wall: Program;
  readonly #edge: Program;
  readonly #dot: Program;
  readonly #person: Program;
  readonly #halo: Program;
  readonly #beam: Program;
  readonly #vaos: Record<
    'roofs' | 'gardens' | 'walls' | 'ways' | 'meets' | 'people' | 'border',
    Shape
  >;
  readonly #empty: WebGLVertexArrayObject;
  /** Metres from the wells up to which their ways are shown, and how much of that is there. */
  #reach = 0;
  #shown = 0;
  #matrix = new Float32Array(16);
  #up = 0;

  constructor(gl: Gl, file: SceneFile, model: Model) {
    this.#gl = gl;
    this.#file = file;
    this.model = model;
    this.#veil = new Program(gl, SCREEN_VERTEX, shader.VEIL_FRAGMENT);
    this.#plate = new Program(gl, shader.PLATE_VERTEX, shader.PLATE_FRAGMENT);
    this.#way = new Program(gl, shader.WAY_VERTEX, shader.WAY_FRAGMENT);
    this.#meet = new Program(gl, shader.MEET_VERTEX, shader.MEET_FRAGMENT);
    this.#roof = new Program(gl, shader.ROOF_VERTEX, shader.ROOF_FRAGMENT);
    this.#wall = new Program(gl, shader.WALL_VERTEX, shader.WALL_FRAGMENT);
    this.#edge = new Program(gl, shader.EDGE_VERTEX, shader.EDGE_FRAGMENT);
    this.#dot = new Program(gl, shader.DOT_VERTEX, shader.DOT_FRAGMENT);
    this.#person = new Program(gl, shader.PERSON_VERTEX, shader.PERSON_FRAGMENT);
    this.#halo = new Program(gl, shader.HALO_VERTEX, shader.HALO_FRAGMENT);
    this.#beam = new Program(gl, shader.BEAM_VERTEX, shader.BEAM_FRAGMENT);
    this.#vaos = {
      roofs: shape(gl, model.roofs, [SIZE.roof], 0),
      gardens: shape(gl, model.gardens, [SIZE.roof], 0),
      walls: shape(gl, model.walls, [4], 1),
      ways: shape(gl, model.ways, [4, 4], 1),
      meets: shape(gl, model.meets, [4, 1], 1),
      people: shape(gl, model.people, [4, 3], 1),
      border: shape(gl, model.border, [3], 1),
    };
    this.#empty = gl.createVertexArray();
  }

  static of(gl: Gl, file: SceneFile): OutbreakPainter | null {
    const model = modelOf(file);
    return model && new OutbreakPainter(gl, file, model);
  }

  /** Returns whether something still moves although time stands still. */
  update({ dt, still }: Frame, { ways }: OutbreakView): boolean {
    const target = ways ? 1 : 0;
    this.#shown += (target - this.#shown) * (still ? 1 : 1 - Math.exp(-dt * 3));
    if (ways) this.#reach = still ? 1e4 : Math.min(1e4, this.#reach + dt * FILL);
    else if (this.#shown < 0.02) this.#reach = 0;
    return !still;
  }

  render(args: CustomRenderMethodInput, frame: Frame, fade: number, pitch: number): void {
    const gl = this.#gl;
    const { model } = this;
    const matrix = local(args, model);
    this.#matrix = matrix;
    this.#up = smooth(12, 44, pitch);
    const { now, speed, ratio, wall } = frame;
    const t = now - this.#file.start;
    const [lon, lat] = this.#middle;
    // When days fly by, day and night would only flicker.
    const blur = Math.min(1, speed / 0.4);
    // A model in the full light of noon would be nothing but grey.
    const dark = 0.45 + 0.55 * (darkness(now, lon, lat) * (1 - blur) + 0.6 * blur);
    // From above everyone lies in a row behind the house, as on the map of 1854. From the side
    // the rows stand up.
    const up = this.#up;
    const use = (program: Program) => {
      program
        .use()
        .float('u_viewport', gl.drawingBufferWidth, gl.drawingBufferHeight)
        .float('u_ratio', ratio)
        .float('u_fade', fade)
        .float('u_dark', dark)
        .float('u_roof', ROOF)
        .float('u_time', frame.still ? 0 : wall % 1000)
        .float('u_now', t)
        .float('u_up', up)
        .float('u_shown', this.#shown)
        .float('u_reach', this.#reach)
        .float('u_bounds', ...model.bounds);
      gl.uniformMatrix4fv(program.at('u_matrix'), false, matrix);
      return program;
    };
    const draw = (program: Program, { vao, count }: Shape, mode: number, vertices: number) => {
      use(program);
      gl.bindVertexArray(vao);
      gl.drawArraysInstanced(mode, 0, vertices, count);
    };

    const cover = (height: number, { vao, count }: Shape) => {
      use(this.#roof).float('u_height', height);
      gl.bindVertexArray(vao);
      gl.drawArrays(gl.TRIANGLES, 0, count);
    };

    flat(gl);
    gl.bindVertexArray(this.#empty);
    use(this.#veil);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    use(this.#plate);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    draw(this.#way, this.#vaos.ways, gl.TRIANGLE_STRIP, 4);
    cover(0, this.#vaos.gardens);
    if (this.#shown > 0.01) draw(this.#meet, this.#vaos.meets, gl.TRIANGLE_STRIP, 4);

    // From here on what is near covers what is behind it.
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.depthRange(0, 1);
    gl.clearDepth(1);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    draw(this.#wall, this.#vaos.walls, gl.TRIANGLE_STRIP, 4);
    cover(ROOF, this.#vaos.roofs);
    gl.depthMask(false);
    draw(this.#edge, this.#vaos.walls, gl.TRIANGLE_STRIP, 4);
    gl.depthMask(true);
    draw(this.#person, this.#vaos.people, gl.TRIANGLES, 36);

    gl.depthMask(false);
    if (this.#shown > 0.01) draw(this.#dot, this.#vaos.border, gl.TRIANGLE_STRIP, 4);
    // Light adds to light, and no roof stops it.
    gl.disable(gl.DEPTH_TEST);
    gl.blendFunc(gl.ONE_MINUS_DST_COLOR, gl.ONE);
    draw(this.#halo, this.#vaos.people, gl.TRIANGLE_STRIP, 4);
    use(this.#beam);
    gl.bindVertexArray(this.#empty);
    for (const { at, suspect, closed } of model.wells) {
      const shut = closed !== null && now >= closed ? 1 : 0;
      this.#beam.float('u_at', ...at).float('u_kind', suspect ? 1 : 0, shut);
      for (const part of [0, 1]) {
        this.#beam.float('u_part', part);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    }
    gl.bindVertexArray(null);
    // The names of the map come next, and no house should hide them.
    gl.depthMask(true);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    flat(gl);
  }

  /** The house at a place of the picture. Both are given in parts of it, from 0 to 1. */
  houseAt(x: number, y: number, near: number): OutbreakFile['houses'][number] | null {
    const m = this.#matrix;
    const { houses } = this.#file.outbreak ?? { houses: [] };
    let best = null;
    let least = near;
    for (const [i, house] of houses.entries()) {
      const [east = 0, south = 0] = this.model.houses[i] ?? [];
      const height = ROOF + this.#up * house.seized.length * 1.5;
      const at = (row: number) =>
        (m[row] ?? 0) * east +
        (m[4 + row] ?? 0) * south +
        (m[8 + row] ?? 0) * height +
        (m[12 + row] ?? 0);
      const w = at(3);
      if (w <= 0) continue;
      const d = Math.hypot((at(0) / w + 1) / 2 - x, ((1 - at(1) / w) / 2 - y) * this.#aspect);
      if (d < least) [best, least] = [house, d];
    }
    return best;
  }
  get #aspect(): number {
    return this.#gl.drawingBufferHeight / Math.max(1, this.#gl.drawingBufferWidth);
  }

  get #middle(): [number, number] {
    const wells = this.#file.scene.outbreak?.wells;
    return (wells?.find(({ suspect }) => suspect) ?? wells?.[0])?.at ?? [0, 0];
  }
}

interface Shape {
  vao: WebGLVertexArrayObject;
  count: number;
}

function shape(gl: Gl, data: Float32Array, sizes: number[], divisor: 0 | 1): Shape {
  const vao = gl.createVertexArray();
  const buffer = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  const row = sizes.reduce((a, b) => a + b, 0);
  let offset = 0;
  sizes.forEach((size, location) => {
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, size, gl.FLOAT, false, row * 4, offset);
    gl.vertexAttribDivisor(location, divisor);
    offset += size * 4;
  });
  gl.bindVertexArray(null);
  return { vao, count: data.length / row };
}

/**
 * From metres around the well to the screen. The library hands out its matrix with all digits, so
 * the large numbers cancel out before the graphics card sees them.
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
