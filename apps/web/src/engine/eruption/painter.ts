import type { EruptionFile, I18nText, LonLat, SceneFile } from '@atlas/format';
import type { CustomRenderMethodInput } from 'maplibre-gl';
import { flat, Program, SCREEN_VERTEX, texture } from '../gl.ts';
import type { Frame } from '../layer.ts';
import { CLOUD, clouds, local, type Shape, shape, smooth } from '../near.ts';
import { darkness } from '../sun.ts';
import { BayPainter } from './bay.ts';
import { cloudAt, depthsAt, endOf, knownFrom } from './hours.ts';
import { type Model, modelOf } from './model.ts';
import * as shader from './shaders.ts';

type Gl = WebGL2RenderingContext;

/** What can be switched on in such a scene. */
export interface EruptionView {
  /** Where people were found, at any time. */
  finds: boolean;
}

/** Stones in the air and balls of a cloud that can be told apart. More would only cost time. */
const STONES = 2600;
const PUFFS = 620;
/** Minutes in which it gets dark below the cloud, and light again when nothing falls any more. */
const DIMS = 40;
const CLEARS = 300;

/** Draws a town that is buried, metre by metre. Backwards it comes out of the ash again. */
export class EruptionPainter {
  readonly model: Model;
  readonly #file: SceneFile;
  readonly #eruption: EruptionFile;
  readonly #gl: Gl;
  readonly #programs: Record<
    'veil' | 'ground' | 'solid' | 'stone' | 'cloud' | 'find' | 'place',
    Program
  >;
  readonly #shapes: Record<'squares' | 'unexcavated' | 'solids' | 'finds' | 'places', Shape>;
  readonly #empty: WebGLVertexArrayObject;
  readonly #soft: WebGLTexture;
  readonly #bay: BayPainter;
  #finds = 0;
  #matrix = new Float32Array(16);

  constructor(gl: Gl, file: SceneFile, eruption: EruptionFile) {
    this.#gl = gl;
    this.#file = file;
    this.#eruption = eruption;
    const model = modelOf(file, eruption);
    this.model = model;
    const program = (vertex: string, fragment: string) => new Program(gl, vertex, fragment);
    this.#programs = {
      veil: program(SCREEN_VERTEX, shader.VEIL_FRAGMENT),
      ground: program(shader.GROUND_VERTEX, shader.GROUND_FRAGMENT),
      solid: program(shader.SOLID_VERTEX, shader.SOLID_FRAGMENT),
      stone: program(shader.STONE_VERTEX, shader.STONE_FRAGMENT),
      cloud: program(shader.CLOUD_VERTEX, shader.CLOUD_FRAGMENT),
      find: program(shader.FIND_VERTEX, shader.FIND_FRAGMENT),
      place: program(shader.PLACE_VERTEX, shader.PLACE_FRAGMENT),
    };
    this.#shapes = {
      squares: shape(gl, model.squares, [2]),
      unexcavated: shape(gl, model.unexcavated, [2]),
      solids: shape(gl, model.solids, [3, 3, 3]),
      finds: shape(gl, model.finds, [4], new Float32Array()),
      places: shape(gl, model.places, [4], new Float32Array()),
    };
    this.#empty = gl.createVertexArray();
    this.#soft = texture(gl, gl.TEXTURE_2D, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, CLOUD, CLOUD, 0, gl.RG, gl.UNSIGNED_BYTE, clouds());
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.generateMipmap(gl.TEXTURE_2D);
    this.#bay = new BayPainter(gl, file, eruption, this.#soft);
  }

  /** Returns whether something still moves although time stands still. */
  update({ now, dt, still, zoom }: Frame, { finds }: EruptionView): boolean {
    const goal = finds ? 1 : 0;
    this.#finds += (goal - this.#finds) * (still ? 1 : 1 - Math.exp(-dt * 4));
    if (BayPainter.there(zoom) > 0 && !still && this.#bay.moves(now)) return true;
    const minute = this.#minute(now);
    const falls = this.#eruption.layers.some(({ from, to }) => minute >= from && minute < to);
    const moves = falls || cloudAt(this.#eruption, minute) !== null;
    return !still && (moves || Math.abs(this.#finds - goal) > 0.01);
  }

  #minute(now: number): number {
    return (now - this.#file.start) * 1440;
  }

  /** How dark it was below the cloud. How bright exactly, no source says. */
  #dark(now: number, minute: number, speed: number): number {
    const [lon, lat] = this.#eruption.origin;
    const blur = Math.min(1, speed / 0.5);
    const night = darkness(now, lon, lat) * (1 - blur) + 0.5 * blur;
    const { layers } = this.#eruption;
    const begins = Math.min(...layers.map(({ from }) => from));
    const ends = endOf(this.#eruption);
    const below = smooth(begins, begins + DIMS, minute) * (1 - smooth(ends, ends + CLEARS, minute));
    return Math.min(1, Math.max(night * 0.72, below * 0.58 + night * 0.12));
  }

  /** The mountain and its cloud, while the town is too small to be seen. */
  far(args: CustomRenderMethodInput, frame: Frame): void {
    this.#bay.render(args, frame);
  }

  render(
    args: CustomRenderMethodInput,
    { now, speed, ratio, wall, zoom, still }: Frame,
    fade: number,
    bearing: number,
    here: LonLat,
  ): void {
    const gl = this.#gl;
    const { model } = this;
    const eruption = this.#eruption;
    const programs = this.#programs;
    const shapes = this.#shapes;
    const minute = this.#minute(now);
    const matrix = local(args, model);
    this.#matrix = matrix;
    const dark = this.#dark(now, minute, speed);
    const depths = depthsAt(eruption, minute);
    const depth = depths.reduce((sum, d) => sum + d, 0);
    // Half a hand of something new is enough to hide what lies below it.
    const top = { white: 0, grey: 0, ash: 0 };
    let hidden = 0;
    for (const [i, layer] of [...eruption.layers.entries()].reverse()) {
      const share = Math.min(1 - hidden, (depths[i] ?? 0) / 0.05);
      top[layer.what] += share;
      hidden += share;
    }
    const look = (bearing * Math.PI) / 180;
    const cloud = cloudAt(eruption, minute);
    const rain = eruption.layers.find(({ from, to }) => minute >= from && minute < to);
    const use = (name: keyof typeof programs) => {
      const program = programs[name];
      program
        .use()
        .float('u_viewport', gl.drawingBufferWidth, gl.drawingBufferHeight)
        .float('u_ratio', ratio)
        .float('u_fade', fade)
        .float('u_dark', dark)
        .float('u_time', still ? 0 : wall % 3600)
        .float('u_now', minute / 60)
        .float('u_depth', depth)
        .float('u_top', top.white, top.grey, top.ash)
        .float('u_bounds', ...model.bounds)
        .float('u_look', Math.sin(look), -Math.cos(look))
        .float('u_uphill', ...eruption.uphill)
        .float('u_cloud', cloud?.front ?? 0, cloud?.dense ?? 0)
        .texture('u_soft', 0, gl.TEXTURE_2D, this.#soft);
      gl.uniformMatrix4fv(program.at('u_matrix'), false, matrix);
      return program;
    };
    const sheet = (kind: number, z: number, area?: Shape) => {
      use('ground')
        .float('u_kind', kind)
        .float('u_sheet', area ? 0 : 1, z);
      gl.bindVertexArray(area?.vao ?? this.#empty);
      gl.drawArrays(area ? gl.TRIANGLES : gl.TRIANGLE_STRIP, 0, area?.count ?? 4);
    };

    flat(gl);
    gl.bindVertexArray(this.#empty);
    use('veil');
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (depth < 0.02) {
      sheet(0, 0);
      sheet(1, 0, shapes.squares);
    } else {
      // Nothing is left of the streets, so the ash can take their place.
      sheet(3, depth);
    }
    sheet(2, depth, shapes.unexcavated);

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.depthRange(0, 1);
    gl.clearDepth(1);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    // The ash first, without a colour: whatever is below it stays hidden.
    if (depth >= 0.02) {
      gl.colorMask(false, false, false, false);
      sheet(3, depth);
      gl.colorMask(true, true, true, true);
    }
    use('solid');
    gl.bindVertexArray(shapes.solids.vao);
    gl.drawArrays(gl.TRIANGLES, 0, shapes.solids.count);

    gl.depthMask(false);
    const sprites = (count: number, vao = this.#empty) => {
      gl.bindVertexArray(vao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    };
    if (rain && rain.what !== 'ash' && !still) {
      const wide = 520 * 2 ** (16.5 - Math.max(14.5, zoom));
      use('stone')
        .float('u_here', ...model.local(here), wide)
        .float('u_rain', 1);
      sprites(STONES);
    }
    gl.disable(gl.DEPTH_TEST);
    if (cloud) {
      use('cloud');
      sprites(PUFFS);
    }
    use('place');
    sprites(shapes.places.count, shapes.places.vao);
    use('find').float('u_all', this.#finds);
    sprites(shapes.finds.count, shapes.finds.vao);

    gl.bindVertexArray(null);
    gl.depthMask(true);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    flat(gl);
  }

  /** What stood at a place of the picture. Both are given in parts of it, from 0 to 1. */
  at(x: number, y: number, near: number): I18nText | null {
    const { buildings } = this.#eruption;
    return this.#nearest(buildings, ({ at }) => at, x, y, near)?.name ?? null;
  }

  /** Who was found at a place of the picture, as far as their light burns. */
  findAt(x: number, y: number, near: number, now: number): EruptionFile['finds'][number] | null {
    const minute = this.#minute(now);
    const shown = this.#eruption.finds.filter(
      ({ layer }) => this.#finds > 0.5 || minute >= knownFrom(this.#eruption, layer),
    );
    return this.#nearest(shown, ({ at }) => this.model.local(at), x, y, near);
  }

  #nearest<T>(
    things: readonly T[],
    place: (thing: T) => readonly [number, number],
    x: number,
    y: number,
    near: number,
  ): T | null {
    const m = this.#matrix;
    const aspect = this.#gl.drawingBufferHeight / Math.max(1, this.#gl.drawingBufferWidth);
    let best = null;
    let least = near;
    for (const thing of things) {
      const [east, south] = place(thing);
      const at = (row: number) =>
        (m[row] ?? 0) * east +
        (m[4 + row] ?? 0) * south +
        (m[8 + row] ?? 0) * 5 +
        (m[12 + row] ?? 0);
      const w = at(3);
      if (w <= 0) continue;
      const d = Math.hypot((at(0) / w + 1) / 2 - x, ((1 - at(1) / w) / 2 - y) * aspect);
      if (d < least) [best, least] = [thing, d];
    }
    return best;
  }
}
