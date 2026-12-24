import { toGregorian } from '@atlas/chronology';
import type { FrontMeta, Pack } from '@atlas/format';
import type { CustomRenderMethodInput } from 'maplibre-gl';
import type { TerritoryModel } from '../data/territories.ts';
import { flat, Program, rgb, texture, toMercator } from '../gl.ts';
import type { Frame, Layer } from '../layer.ts';
import { bindPartVertices, type TerritoryLayer } from './territories.ts';

type Gl = WebGL2RenderingContext;
const MOST = 4;
const NEVER = 1e6;
/** For how many days a front fades after its end. */
const FADE = 3;
/** Bytes of one index. */
const INDEX = 4;
const sum = (numbers: number[]) => numbers.reduce((a, b) => a + b, 0);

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
  float arrival(int layer, vec2 at) {
    ivec2 size = textureSize(u_field, 0).xy;
    vec2 p = (at - u_bounds.xy) / (u_bounds.zw - u_bounds.xy) * vec2(size) - 0.5;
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
  uniform float u_side[${MOST}];
  uniform float u_rest[${MOST}];
  float clock(int i) { return min(u_now, u_rest[i]); }
  void settle(inout float times[${MOST}]) {
    bool seen[${MOST}];
    bool passed[${MOST}];
    for (int i = 0; i < u_count; i++) { seen[i] = false; passed[i] = false; }
    float holder = 0.0;
    for (int n = 0; n < u_count; n++) {
      int next = -1;
      for (int i = 0; i < u_count; i++) {
        if (!seen[i] && (next < 0 || times[i] < times[next])) next = i;
      }
      seen[next] = true;
      bool late = u_side[next] == holder;
      for (int i = 0; i < u_count; i++) {
        bool against = (u_side[i] == 0.0) != (u_side[next] == 0.0);
        late = late || (passed[i] && against && u_offset[i] > u_offset[next] && times[next] <= u_rest[i]);
      }
      passed[next] = times[next] <= clock(next);
      if (late) times[next] = 1e6;
      else if (passed[next]) holder = u_side[next];
    }
  }`;

const PAINT = `${FIELD}${SETTLE}
  void main() {
    if (outside()) discard;
    float times[${MOST}];
    for (int i = 0; i < u_count; i++) times[i] = arrival(i, v_mercator);
    settle(times);
    float latest = -1e6;
    vec3 color = vec3(0.0);
    for (int i = 0; i < u_count; i++) {
      float t = times[i];
      if (u_now >= u_offset[i] && t <= clock(i) && t > latest) { latest = t; color = u_color[i]; }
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
  /** The front that took a place last, or -1 where nothing was ever taken. */
  int ownerOf(float times[${MOST}]) {
    int owner = -1;
    float latest = -1e6;
    for (int i = 0; i < u_count; i++) {
      if (u_now >= u_offset[i] && times[i] <= clock(i) && times[i] > latest) { latest = times[i]; owner = i; }
    }
    return owner;
  }
  float sideAt(vec2 at) {
    float times[${MOST}];
    for (int i = 0; i < u_count; i++) times[i] = arrival(i, at);
    settle(times);
    int owner = ownerOf(times);
    return owner < 0 ? 0.0 : u_side[owner];
  }
  void main() {
    if (outside()) discard;
    float times[${MOST}];
    vec2 rise[${MOST}];
    float slopes[${MOST}];
    vec2 right = dFdx(v_mercator), up = dFdy(v_mercator);
    for (int i = 0; i < u_count; i++) {
      times[i] = arrival(i, v_mercator);
      rise[i] = vec2(dFdx(times[i]), dFdy(times[i]));
      slopes[i] = max(length(rise[i]), 1e-5);
    }
    settle(times);
    int owner = ownerOf(times);
    float side = owner < 0 ? 0.0 : u_side[owner];
    vec4 sum = vec4(0.0);
    if (owner >= 0) {
      float latest = times[owner];
      float age = u_now - latest;
      // Two densities blend over one zoom step, so the hatching neither grows nor jumps.
      float lines = mix(hatch(70.0), hatch(140.0), smoothstep(0.0, 1.0, fract(u_zoom)));
      sum = vec4(vec3(0.04, 0.05, 0.06), 1.0) * lines * 0.26;
      // Land taken in the last days still glows; the direction of the attack stays readable.
      // What lies behind the line of departure was held before and is no news.
      float fresh = smoothstep(0.0, 0.05, latest - u_offset[owner]);
      float heat = exp(-age * 1.1) * fresh;
      vec3 ember = mix(vec3(0.95, 0.30, 0.12), vec3(1.0, 0.72, 0.36), heat * heat);
      sum = sum * (1.0 - heat * 0.5) + vec4(ember, 1.0) * heat * 0.42;
      // Where the front stood at the start of each day.
      float whole = abs(fract(latest - 0.5) - 0.5) / slopes[owner] / u_ratio;
      float ring = (1.0 - smoothstep(0.35, 1.1, whole)) * smoothstep(0.15, 0.5, age) * exp(-age * 0.12) * fresh;
      ring *= 1.0 - smoothstep(0.12, 0.35, slopes[owner] * u_ratio);
      sum += vec4(vec3(1.0, 0.86, 0.72), 1.0) * ring * 0.34 * (1.0 - sum.a);
    }
    for (int i = 0; i < u_count; i++) {
      float d = (clock(i) - times[i]) / slopes[i] / u_ratio;
      if (u_now < u_offset[i] || (owner >= 0 && owner != i) || abs(d) > 24.0) continue;
      // Where an advance ended the times rise like a wall, and that looks like a line even when the
      // land on both sides is in the same hands. A front is only where the other side begins.
      float reach = (d < 0.0 ? -1.0 : 1.0) * (abs(d) * 1.25 + 1.5) * u_ratio;
      vec2 way = rise[i] / slopes[i] * reach;
      if (sideAt(v_mercator + right * way.x + up * way.y) == side) continue;
      float core = 1.0 - smoothstep(0.9, 1.9, abs(d));
      float glow = exp(-abs(d) * (d > 0.0 ? 0.16 : 0.34));
      float pulse = 0.86 + 0.14 * sin(u_wall * 2.4 + v_mercator.x * 900.0);
      vec3 tone = mix(u_color[i], vec3(1.0, 0.38, 0.16), 0.72);
      sum = sum * (1.0 - core) + vec4(mix(tone, vec3(1.0, 0.93, 0.82), 0.72), 1.0) * core;
      sum += vec4(tone, 0.35) * glow * 0.55 * pulse * (1.0 - core);
    }
    o_color = sum * u_fade;
  }`;

/**
 * Which arrivals count at one place. A front takes land only from the other side: a state wins back
 * what it had lost, and an attacker does not conquer again what is already his. After its campaign
 * a front takes nothing more, and neither where a later campaign of the opponent has been before and
 * is not over yet. Without that the map would keep slivers of fronts that are long gone.
 */
export function settle(
  times: number[],
  fronts: Pick<FrontMeta, 'actor' | 'regains' | 'start' | 'rest'>[],
): number[] {
  const settled = times.map((t, i) => (t > (fronts[i]?.rest ?? 0) ? NEVER : t));
  const order = settled.map((_, i) => i).sort((a, b) => (times[a] ?? 0) - (times[b] ?? 0));
  const passed: typeof fronts = [];
  let holder: string | null = null;
  for (const i of order) {
    const front = fronts[i];
    const t = settled[i] ?? NEVER;
    if (!front || t === NEVER) continue;
    const late = passed.some(
      (p) => p.regains !== front.regains && p.start > front.start && t <= p.rest,
    );
    passed.push(front);
    if (late || sideOf(front) === holder) settled[i] = NEVER;
    else holder = sideOf(front);
  }
  return settled;
}

/** Who gets the land. Null is the state whose country it is. */
const sideOf = (front?: Pick<FrontMeta, 'actor' | 'regains'>) =>
  !front || front.regains ? null : front.actor;

interface Theatre {
  fronts: FrontMeta[];
  start: number;
  end: number;
  /** The first day of the war, from which the days are counted. */
  since: number;
  /** For how many days the front fades after its end. */
  fade: number;
  /** Of each country, because land that was won back has the colour of its own. */
  parts: Uint32Array[];
  field: WebGLTexture | null;
  data: Float32Array;
  vao: WebGLVertexArrayObject | null;
  vertices: WebGLBuffer | null;
  /** How many indices of the vertex array belong to each country. */
  counts: number[];
}

/**
 * The campaign whose days are counted: the one the visitor looks at. In Normandy it is day 1 when in
 * the East it is day 1081. If several lie over each other, the largest one counts. The place is in
 * Mercator units from 0 to 1, as the bounds are.
 */
export function campaignAt<
  T extends { start: number; end: number; fronts: Pick<FrontMeta, 'bounds'>[] },
>(theatres: T[], now: number, [x, y]: readonly [number, number]): T | undefined {
  const size = ({ fronts }: T) => {
    const [west, north, east, south] = fronts[0]?.bounds ?? [0, 0, 0, 0];
    return (east - west) * (south - north);
  };
  const covers = ({ bounds: [west, north, east, south] }: Pick<FrontMeta, 'bounds'>) =>
    y >= north && y <= south && (((x - west) % 1) + 1) % 1 <= east - west;
  return theatres
    .filter((t) => now >= t.start && now <= t.end && t.fronts.some(covers))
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
        since: Math.min(...fronts.map((f) => f.since)),
        fade: fronts.some((f) => f.passes) ? 0 : FADE,
        parts: [],
        field: null,
        data,
        vao: null,
        vertices: null,
        counts: [],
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
      if (now < theatre.start || now > theatre.end + theatre.fade) continue;
      running = true;
      this.#prepare(theatre);
    }
    return running && this.visible;
  }

  #prepare(theatre: Theatre): void {
    const gl = this.#gl;
    if (!gl) return;
    if (theatre.parts.length === 0) {
      // Not the first day of the front: a state can still grow after it.
      const { dataset, entities, at } = (theatre.fronts[0] as FrontMeta).theatre;
      theatre.parts = entities.map((entity) => this.#model.partsOf([entity], dataset, at));
      this.#model.prepare(at, at + 1);
    }
    // The shared vertex memory moves when it grows; the vertex array has to follow.
    if (theatre.vertices === this.#territories.vertexBuffer && theatre.counts.length > 0) return;
    const lands = theatre.parts.map((parts) => this.#territories.indicesOf(parts));
    if (lands.some((indices) => !indices)) return;
    if (theatre.vao) gl.deleteVertexArray(theatre.vao);
    theatre.vao = gl.createVertexArray();
    gl.bindVertexArray(theatre.vao);
    bindPartVertices(gl, this.#territories.vertexBuffer);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    const counts = lands.map((indices) => indices?.length ?? 0);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, sum(counts) * INDEX, gl.STATIC_DRAW);
    lands.forEach((indices, i) => {
      if (indices)
        gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, sum(counts.slice(0, i)) * INDEX, indices);
    });
    gl.bindVertexArray(null);
    theatre.vertices = this.#territories.vertexBuffer;
    theatre.counts = counts;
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
      if (theatre.counts.length === 0 || now < theatre.start || now > theatre.end + theatre.fade)
        continue;
      program
        .use(args)
        .texture('u_field', 0, gl.TEXTURE_2D_ARRAY, theatre.field)
        .float('u_bounds', ...(theatre.fronts[0]?.bounds ?? [0, 0, 1, 1]))
        .int('u_count', theatre.fronts.length)
        .float('u_now', now - theatre.start)
        .float('u_fade', now > theatre.end ? 1 - (now - theatre.end) / theatre.fade : 1);
      gl.uniform1fv(
        program.at('u_offset'),
        theatre.fronts.map((f) => f.start - theatre.start),
      );
      gl.uniform1fv(
        program.at('u_rest'),
        theatre.fronts.map((f) => f.rest - theatre.start),
      );
      const sides = [null, ...new Set(theatre.fronts.map(sideOf).filter((s) => s !== null))];
      gl.uniform1fv(
        program.at('u_side'),
        theatre.fronts.map((f) => sides.indexOf(sideOf(f))),
      );
      if (frame) {
        program
          .float('u_ratio', frame.ratio)
          .float('u_zoom', frame.zoom)
          .float('u_wall', frame.still ? 0 : frame.wall);
      }
      gl.bindVertexArray(theatre.vao);
      theatre.counts.forEach((count, land) => {
        gl.uniform3fv(
          program.at('u_color'),
          theatre.fronts.flatMap((f) => rgb(f.colors[land] ?? '#ffffff')),
        );
        const before = sum(theatre.counts.slice(0, land));
        gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, before * INDEX);
      });
      gl.bindVertexArray(null);
    }
  }

  render(gl: Gl, args: CustomRenderMethodInput, frame: Frame): void {
    flat(gl);
    this.#drawAll(gl, args, this.#effects, frame);
  }

  /** "Day 9" of the campaign that runs now at this place. */
  campaignDay(now: number, lng: number, lat: number): number | null {
    const theatre = campaignAt(this.#theatres, now, toMercator(lng, lat));
    if (!theatre) return null;
    const local = (t: number) => {
      const { year, month, day } = toGregorian(t + 1 / 24);
      return Date.UTC(year, month - 1, day) / 86400000;
    };
    return local(now) - local(theatre.since) + 1;
  }
}
