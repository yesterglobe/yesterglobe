import { toGregorian } from '@atlas/chronology';
import type { FrontMeta, Pack } from '@atlas/format';
import type { CustomRenderMethodInput } from 'maplibre-gl';
import type { TerritoryModel } from '../data/territories.ts';
import { flat, Program, rgb, texture } from '../gl.ts';
import type { Frame, Layer } from '../layer.ts';
import { bindPartVertices, type TerritoryLayer } from './territories.ts';

type Gl = WebGL2RenderingContext;
const MOST = 4;
const NEVER = 1e6;

const VERTEX = `
  layout(location = 0) in vec2 a_position;
  out vec2 v_mercator;
  void main() {
    v_mercator = a_position;
    gl_Position = projectTile(a_position);
  }`;

/** Arrival times are filtered with a cubic B-spline: a front must never show the grid. */
const FIELD = `
  in vec2 v_mercator;
  out vec4 o_color;
  uniform sampler2DArray u_field;
  uniform vec4 u_bounds;
  uniform int u_count;
  uniform float u_now;
  uniform float u_fade;
  uniform float u_offset[${MOST}];
  uniform vec3 u_color[${MOST}];
  vec4 spline(float x) {
    float y = 1.0 - x;
    return vec4(y * y * y, 3.0 * x * x * x - 6.0 * x * x + 4.0, 3.0 * y * y * y - 6.0 * y * y + 4.0, x * x * x) / 6.0;
  }
  bool outside() {
    return any(lessThan(v_mercator, u_bounds.xy)) || any(greaterThan(v_mercator, u_bounds.zw));
  }
  float arrival(int layer) {
    ivec2 size = textureSize(u_field, 0).xy;
    vec2 p = (v_mercator - u_bounds.xy) / (u_bounds.zw - u_bounds.xy) * vec2(size) - 0.5;
    ivec2 i = ivec2(floor(p));
    vec4 wx = spline(fract(p.x)), wy = spline(fract(p.y));
    float sum = 0.0;
    for (int y = 0; y < 4; y++) {
      float row = 0.0;
      for (int x = 0; x < 4; x++) {
        row += wx[x] * texelFetch(u_field, ivec3(clamp(i + ivec2(x - 1, y - 1), ivec2(0), size - 1), layer), 0).r;
      }
      sum += wy[y] * row;
    }
    return sum + u_offset[layer];
  }`;

/** The same as `settle` below, for the graphics card. Land not lost yet shows no line either. */
const SETTLE = `
  uniform float u_regains[${MOST}];
  void settle(inout float times[${MOST}]) {
    float lost = 1e6;
    for (int i = 0; i < u_count; i++) if (u_regains[i] < 0.5) lost = min(lost, times[i]);
    for (int i = 0; i < u_count; i++) {
      if (u_regains[i] > 0.5 && lost > min(times[i], u_now)) times[i] = 1e6;
    }
  }`;

const PAINT = `${FIELD}${SETTLE}
  void main() {
    if (outside()) discard;
    float times[${MOST}];
    for (int i = 0; i < u_count; i++) times[i] = arrival(i);
    settle(times);
    float latest = -1e6;
    vec3 color = vec3(0.0);
    for (int i = 0; i < u_count; i++) {
      float t = times[i];
      if (u_now >= u_offset[i] && t <= u_now && t > latest) { latest = t; color = u_color[i]; }
    }
    if (latest < -1e5) discard;
    o_color = vec4(color, 1.0) * u_fade;
  }`;

const EFFECTS = `${FIELD}${SETTLE}
  uniform float u_ratio;
  uniform float u_zoom;
  uniform float u_wall;
  float hatch(float spacing) {
    vec2 m = v_mercator * exp2(floor(u_zoom)) * spacing;
    float a = abs(fract(m.x + m.y) - 0.5);
    float w = fwidth(m.x + m.y);
    return 1.0 - smoothstep(0.10 - w, 0.10 + w, a);
  }
  void main() {
    if (outside()) discard;
    float times[${MOST}];
    float slopes[${MOST}];
    int owner = -1;
    float latest = -1e6;
    for (int i = 0; i < u_count; i++) {
      times[i] = arrival(i);
      slopes[i] = max(length(vec2(dFdx(times[i]), dFdy(times[i]))), 1e-5);
    }
    settle(times);
    for (int i = 0; i < u_count; i++) {
      if (u_now >= u_offset[i] && times[i] <= u_now && times[i] > latest) { latest = times[i]; owner = i; }
    }
    vec4 sum = vec4(0.0);
    if (owner >= 0) {
      float age = u_now - latest;
      // Two densities blend over one zoom step, so the hatching neither grows nor jumps.
      float lines = mix(hatch(70.0), hatch(140.0), smoothstep(0.0, 1.0, fract(u_zoom)));
      sum = vec4(vec3(0.04, 0.05, 0.06), 1.0) * lines * 0.26;
      // Land taken in the last days still glows; the direction of the attack stays readable.
      float heat = exp(-age * 1.1);
      vec3 ember = mix(vec3(0.95, 0.30, 0.12), vec3(1.0, 0.72, 0.36), heat * heat);
      sum = sum * (1.0 - heat * 0.5) + vec4(ember, 1.0) * heat * 0.42;
      // Where the front stood at the start of each day.
      float whole = abs(fract(latest - 0.5) - 0.5) / slopes[owner] / u_ratio;
      float ring = (1.0 - smoothstep(0.35, 1.1, whole)) * smoothstep(0.15, 0.5, age) * exp(-age * 0.12);
      ring *= 1.0 - smoothstep(0.12, 0.35, slopes[owner] * u_ratio);
      sum += vec4(vec3(1.0, 0.86, 0.72), 1.0) * ring * 0.34 * (1.0 - sum.a);
    }
    for (int i = 0; i < u_count; i++) {
      float d = (u_now - times[i]) / slopes[i] / u_ratio;
      if (u_now < u_offset[i] || (owner >= 0 && owner != i)) continue;
      float core = 1.0 - smoothstep(0.9, 1.9, abs(d));
      float glow = exp(-abs(d) * (d > 0.0 ? 0.16 : 0.34));
      float pulse = 0.86 + 0.14 * sin(u_wall * 2.4 + v_mercator.x * 900.0);
      vec3 tone = mix(u_color[i], vec3(1.0, 0.38, 0.16), 0.72);
      sum = sum * (1.0 - core) + vec4(mix(tone, vec3(1.0, 0.93, 0.82), 0.72), 1.0) * core;
      sum += vec4(tone, 0.35) * glow * 0.55 * pulse * (1.0 - core);
    }
    o_color = sum * u_fade;
  }`;

/** Which arrivals count at one place: land is won back only where an opponent had come before. */
export function settle(times: number[], fronts: Pick<FrontMeta, 'regains'>[]): number[] {
  const lost = Math.min(...times.filter((_, i) => !fronts[i]?.regains));
  return times.map((t, i) => (fronts[i]?.regains && lost > t ? NEVER : t));
}

interface Theatre {
  fronts: FrontMeta[];
  start: number;
  end: number;
  parts: Uint32Array;
  field: WebGLTexture | null;
  data: Float32Array;
  vao: WebGLVertexArrayObject | null;
  vertices: WebGLBuffer | null;
  count: number;
}

/** Of several campaigns at the same time, the one over the largest area counts the days. */
export function largest<
  T extends { start: number; end: number; fronts: Pick<FrontMeta, 'bounds'>[] },
>(theatres: T[], now: number): T | undefined {
  const size = ({ fronts }: T) => {
    const [west, north, east, south] = fronts[0]?.bounds ?? [0, 0, 0, 0];
    return (east - west) * (south - north);
  };
  return theatres
    .filter((t) => now >= t.start && now <= t.end)
    .sort((a, b) => size(b) - size(a))[0];
}

/** Moving fronts: where the stored time of arrival equals the current time. */
export class FrontLayer implements Layer {
  readonly id = 'fronts';
  readonly below = 'ocean-low';
  visible = true;
  #model: TerritoryModel;
  #territories: TerritoryLayer;
  #theatres: Theatre[] = [];
  #paint: Program | null = null;
  #effects: Program | null = null;
  #gl: Gl | null = null;
  #now = 0;

  constructor(model: TerritoryModel, territories: TerritoryLayer) {
    this.#model = model;
    this.#territories = territories;
    territories.overpaint = (gl, args) => this.#drawAll(gl, args, this.#paint);
  }

  /** Fronts in the same theatre are drawn together: later control overrides earlier, see `settle`. */
  setFronts(packs: Pack<FrontMeta>[]): void {
    const groups = Map.groupBy(packs, ({ meta: { theatre, bounds } }) =>
      JSON.stringify([theatre, bounds]),
    );
    this.#theatres = [...groups.values()].map((group) => {
      const fronts = group.map((p) => p.meta).slice(0, MOST);
      const { width, height } = fronts[0] as FrontMeta;
      const data = new Float32Array(width * height * fronts.length);
      group.slice(0, MOST).forEach((pack, layer) => {
        const delta = pack.block<Uint16Array>('field');
        const base = layer * width * height;
        for (let i = 0; i < delta.length; i++) {
          const before =
            i % width === 0
              ? i >= width
                ? (data[base + i - width] ?? 0)
                : 0
              : (data[base + i - 1] ?? 0);
          data[base + i] = (before + (delta[i] ?? 0)) & 0xffff;
        }
        for (let i = 0; i < delta.length; i++)
          data[base + i] = (data[base + i] ?? 0) / pack.meta.unitsPerDay;
      });
      return {
        fronts,
        start: Math.min(...fronts.map((f) => f.start)),
        end: Math.max(...fronts.map((f) => f.end)),
        parts: new Uint32Array(),
        field: null,
        data,
        vao: null,
        vertices: null,
        count: 0,
      };
    });
  }

  /** Who controls a point right now, for labels and tooltips. */
  controllerAt(x: number, y: number, now: number): FrontMeta | null {
    let owner: FrontMeta | null = null;
    let latest = Number.NEGATIVE_INFINITY;
    for (const { fronts, data, end } of this.#theatres) {
      if (now > end) continue;
      const reached = fronts.map((front, layer) => {
        const [west, north, east, south] = front.bounds;
        const i = Math.floor(((x - west) / (east - west)) * front.width);
        const j = Math.floor(((y - north) / (south - north)) * front.height);
        if (i < 0 || j < 0 || i >= front.width || j >= front.height) return NEVER;
        return front.start + (data[(layer * front.height + j) * front.width + i] ?? NEVER);
      });
      settle(reached, fronts).forEach((t, layer) => {
        if (t <= now && t > latest) [latest, owner] = [t, fronts[layer] ?? null];
      });
    }
    return owner;
  }

  attach(_map: unknown, gl: Gl): void {
    this.#gl = gl;
    this.#paint = new Program(gl, VERTEX, PAINT);
    this.#effects = new Program(gl, VERTEX, EFFECTS);
  }

  update({ now }: Frame): boolean {
    this.#now = now;
    let running = false;
    for (const theatre of this.#theatres) {
      if (now < theatre.start || now > theatre.end + 3) continue;
      running = true;
      this.#prepare(theatre);
    }
    return running && this.visible;
  }

  #prepare(theatre: Theatre): void {
    const gl = this.#gl;
    if (!gl) return;
    if (theatre.parts.length === 0) {
      const { dataset, entities } = (theatre.fronts[0] as FrontMeta).theatre;
      theatre.parts = this.#model.partsOf(entities, dataset, theatre.start);
      this.#model.prepare(theatre.start, theatre.start + 1);
    }
    // The shared vertex memory moves when it grows; the vertex array has to follow.
    if (theatre.vertices === this.#territories.vertexBuffer && theatre.count > 0) return;
    const indices = this.#territories.indicesOf(theatre.parts);
    if (!indices) return;
    if (theatre.vao) gl.deleteVertexArray(theatre.vao);
    theatre.vao = gl.createVertexArray();
    gl.bindVertexArray(theatre.vao);
    bindPartVertices(gl, this.#territories.vertexBuffer);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    theatre.vertices = this.#territories.vertexBuffer;
    theatre.count = indices.length;
    if (!theatre.field) {
      const { width, height } = theatre.fronts[0] as FrontMeta;
      theatre.field = texture(gl, gl.TEXTURE_2D_ARRAY, gl.NEAREST);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage3D(
        gl.TEXTURE_2D_ARRAY,
        0,
        gl.R32F,
        width,
        height,
        theatre.fronts.length,
        0,
        gl.RED,
        gl.FLOAT,
        theatre.data,
      );
    }
  }

  #drawAll(gl: Gl, args: CustomRenderMethodInput, program: Program | null, frame?: Frame): void {
    if (!this.visible || !program) return;
    for (const theatre of this.#theatres) {
      const now = this.#now;
      if (theatre.count === 0 || now < theatre.start || now > theatre.end + 3) continue;
      program
        .use(args)
        .texture('u_field', 0, gl.TEXTURE_2D_ARRAY, theatre.field)
        .float('u_bounds', ...(theatre.fronts[0]?.bounds ?? [0, 0, 1, 1]))
        .int('u_count', theatre.fronts.length)
        .float('u_now', now - theatre.start)
        .float('u_fade', 1 - Math.max(0, Math.min(1, (now - theatre.end) / 3)));
      gl.uniform1fv(
        program.at('u_offset'),
        theatre.fronts.map((f) => f.start - theatre.start),
      );
      gl.uniform1fv(
        program.at('u_regains'),
        theatre.fronts.map((f) => (f.regains ? 1 : 0)),
      );
      gl.uniform3fv(
        program.at('u_color'),
        theatre.fronts.flatMap((f) => rgb(f.color)),
      );
      if (frame) {
        program
          .float('u_ratio', frame.ratio)
          .float('u_zoom', frame.zoom)
          .float('u_wall', frame.still ? 0 : frame.wall);
      }
      gl.bindVertexArray(theatre.vao);
      gl.drawElements(gl.TRIANGLES, theatre.count, gl.UNSIGNED_INT, 0);
      gl.bindVertexArray(null);
    }
  }

  render(gl: Gl, args: CustomRenderMethodInput, frame: Frame): void {
    flat(gl);
    this.#drawAll(gl, args, this.#effects, frame);
  }

  /** "Day 9" of the campaign running now. */
  campaignDay(now: number): number | null {
    const theatre = largest(this.#theatres, now);
    if (!theatre) return null;
    const local = (t: number) => {
      const { year, month, day } = toGregorian(t + 1 / 24);
      return Date.UTC(year, month - 1, day) / 86400000;
    };
    return local(now) - local(theatre.start) + 1;
  }
}
