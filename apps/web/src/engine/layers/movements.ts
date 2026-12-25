import { parseDate } from '@atlas/chronology';
import type { I18nText, RecordDetail } from '@atlas/format';
import type { CustomRenderMethodInput } from 'maplibre-gl';
import { flat, Program, type Rgb, rgb, toMercator } from '../gl.ts';
import type { Frame, Layer } from '../layer.ts';

type Gl = WebGL2RenderingContext;
const STRIDE = 16;
/** Days after which a finished march has left the map. A long voyage takes its time with this too. */
const LINGER = 5;

const VERTEX = `
  const float LINGER = ${LINGER.toFixed(1)};
  layout(location = 0) in vec4 a_ends;      // this point and the next
  layout(location = 1) in vec3 a_times;     // a whole day, and both ends counted from it
  layout(location = 2) in vec2 a_lengths;   // along the path, in mercator units
  layout(location = 3) in vec4 a_color;     // rgb, width
  layout(location = 4) in vec3 a_style;     // dashed, end of the march from that day, its pace
  uniform vec2 u_viewport;
  uniform float u_ratio;
  uniform float u_zoom;
  uniform vec2 u_now;                       // the whole day and the part of it
  out float v_side;
  out float v_age;
  out float v_length;
  flat out vec4 v_color;
  flat out float v_dashed;
  flat out float v_gone;
  flat out float v_pace;
  void main() {
    vec4 a = projectTile(a_ends.xy);
    vec4 b = projectTile(a_ends.zw);
    float along = float(gl_VertexID >> 1);
    float side = float(gl_VertexID & 1) * 2.0 - 1.0;
    vec2 direction = (b.xy / b.w - a.xy / a.w) * u_viewport;
    direction = length(direction) > 1e-4 ? normalize(direction) : vec2(1.0, 0.0);
    vec4 p = mix(a, b, along);
    // The trail tapers off towards the past.
    float now = u_now.x - a_times.x + u_now.y;
    v_age = now - mix(a_times.y, a_times.z, along);
    float age = max(0.0, v_age);
    // Dashes are thin already and would be lost on a globe seen from far away.
    float least = mix(0.35, 0.9, a_style.x);
    float width = a_color.w * u_ratio * clamp(0.55 + (u_zoom - 3.0) * 0.16, least, 1.5) * mix(0.3, 1.0, exp(-age * 0.3 / a_style.z));
    // A little overlap hides the joints of a bend.
    vec2 offset = vec2(-direction.y, direction.x) * side * width + direction * (along * 2.0 - 1.0) * 0.7;
    p.xy += offset / u_viewport * 2.0 * p.w;
    v_side = side;
    v_length = mix(a_lengths.x, a_lengths.y, along);
    v_color = a_color;
    v_dashed = a_style.x;
    v_pace = a_style.z;
    v_gone = smoothstep(1.0, LINGER, (now - a_style.y) / v_pace);
    gl_Position = p;
  }`;

const FRAGMENT = `
  in float v_side;
  in float v_age;
  in float v_length;
  flat in vec4 v_color;
  flat in float v_dashed;
  flat in float v_gone;
  flat in float v_pace;
  out vec4 o_color;
  uniform float u_wall;
  uniform float u_zoom;
  uniform float u_fade;
  void main() {
    if (v_age < 0.0 || v_gone >= 1.0) discard;
    float edge = 1.0 - smoothstep(0.86, 1.0, abs(v_side));
    float casing = smoothstep(0.52, 0.68, abs(v_side));
    float fresh = exp(-v_age * u_fade / v_pace);
    float scale = exp2(floor(u_zoom)) * 34.0;
    // Chevrons that travel in the direction of march.
    float wave = fract(v_length * scale - abs(v_side) * 0.35 - u_wall * 0.55);
    float chevron = smoothstep(0.0, 0.12, wave) * (1.0 - smoothstep(0.42, 0.56, wave));
    float body = 0.9;
    if (v_dashed > 0.5) {
      // Without a dark rim the thin dashes of ships and aircraft are lost over land.
      float dashes = v_length * scale * 2.0;
      float soft = min(0.2, fwidth(dashes));
      float dash = abs(fract(dashes) - 0.5);
      body = (1.0 - smoothstep(0.3 - soft, 0.3 + soft, dash)) * 0.95;
      edge = 1.0 - smoothstep(0.76, 1.0, abs(v_side));
      casing = smoothstep(0.44, 0.64, abs(v_side));
    }
    float alpha = edge * body * (0.3 + 0.7 * fresh) * (1.0 - v_gone);
    vec3 color = mix(v_color.rgb, vec3(1.0, 0.96, 0.9), 0.3 + 0.3 * fresh + 0.4 * chevron * fresh);
    color = mix(color, vec3(0.03, 0.04, 0.05), casing * 0.9);
    o_color = vec4(color * alpha, alpha);
  }`;

const HEAD_VERTEX = `
  layout(location = 0) in vec4 a_ends;
  layout(location = 1) in vec4 a_color;
  uniform vec2 u_viewport;
  uniform float u_ratio;
  uniform float u_zoom;
  out vec2 v_p;
  flat out vec4 v_color;
  void main() {
    vec4 tip = projectTile(a_ends.xy);
    vec4 back = projectTile(a_ends.zw);
    vec2 forward = (tip.xy / tip.w - back.xy / back.w) * u_viewport;
    forward = length(forward) > 1e-4 ? normalize(forward) : vec2(0.0, 1.0);
    vec2 right = vec2(forward.y, -forward.x);
    vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
    v_p = corner;
    v_color = a_color;
    float size = a_color.w * u_ratio * clamp(0.55 + (u_zoom - 3.0) * 0.16, 0.35, 1.5) * 2.5;
    tip.xy += (right * corner.x + forward * (corner.y + 0.35)) * size / u_viewport * 2.0 * tip.w;
    gl_Position = tip;
  }`;
const HEAD_FRAGMENT = `
  in vec2 v_p;
  flat in vec4 v_color;
  out vec4 o_color;
  void main() {
    vec2 p = vec2(abs(v_p.x), v_p.y);
    float side = dot(p - vec2(0.0, 0.9), normalize(vec2(1.6, 0.8)));
    float back = (-0.34 - 0.46 * p.x - p.y) / 1.1;
    float d = max(side, back);
    float w = fwidth(d);
    float fill = 1.0 - smoothstep(-w, w, d);
    float rim = smoothstep(-0.2 - w, -0.2 + w, d);
    vec3 color = mix(mix(v_color.rgb, vec3(1.0, 0.97, 0.92), 0.72), vec3(0.03, 0.04, 0.05), rim);
    o_color = vec4(color, 1.0) * fill;
  }`;

interface Track {
  id: string;
  title: RecordDetail['record']['title'];
  color: Rgb;
  width: number;
  dashed: boolean;
  /** How slowly the trail fades: 1 for a march of some weeks, more for a voyage of years. */
  pace: number;
  times: number[];
  points: [number, number][];
  lengths: number[];
}

export interface MovingHead {
  id: string;
  title: Track['title'];
  mercator: [number, number];
}

const WIDTHS: Record<string, number> = {
  army: 5.5,
  armour: 6.5,
  air: 3,
  naval: 3.4,
  person: 3,
  trade: 3,
};

/** Armies and ships on their way: a ribbon that grows with time and an arrow at its tip. */
export class MovementLayer implements Layer {
  readonly id = 'movements';
  readonly below = 'label-sea';
  visible = true;
  heads: MovingHead[] = [];
  #tracks: Track[] = [];
  #active: Track[] = [];
  #ribbon: Program | null = null;
  #head: Program | null = null;
  #ribbonVao: WebGLVertexArrayObject | null = null;
  #headVao: WebGLVertexArrayObject | null = null;
  #ribbonBuffer: WebGLBuffer | null = null;
  #headBuffer: WebGLBuffer | null = null;
  #segments = 0;
  #dirty = false;

  setTracks(details: RecordDetail[], colors: Record<string, string>): void {
    this.#tracks = details.flatMap(({ record, related }) => {
      const track = record.components.track;
      if (!track) return [];
      const stops = track.path.map((p) => {
        const date = parseDate(p.t);
        const t = date.precision === 'minute' ? date.earliest : (date.earliest + date.latest) / 2;
        return { t, m: toMercator(p.at[0], p.at[1]) };
      });
      const { points, times } = smooth(theShortWay(stops));
      const lengths = [0];
      for (let i = 1; i < points.length; i++) {
        const [a, b] = [points[i - 1] as [number, number], points[i] as [number, number]];
        lengths.push((lengths[i - 1] ?? 0) + Math.hypot(b[0] - a[0], b[1] - a[1]));
      }
      const actor = (track.actor ?? '').replace('state:', '');
      return [
        {
          id: record.id,
          // On the map "10th Army" says enough; what it does there can be seen.
          title: shortName(
            related.find((r) => r.record.kind === 'actor.formation')?.record.title ?? record.title,
          ),
          color: rgb(colors[actor] ?? '#e8e2d2'),
          width: WIDTHS[track.means] ?? 5,
          dashed: track.means === 'naval' || track.means === 'air',
          pace: paceOf(times),
          points,
          times,
          lengths,
        },
      ];
    });
    this.#dirty = true;
  }

  attach(_map: unknown, gl: Gl): void {
    this.#ribbon = new Program(gl, VERTEX, FRAGMENT);
    this.#head = new Program(gl, HEAD_VERTEX, HEAD_FRAGMENT);
    const layout = (sizes: number[]) => {
      const vao = gl.createVertexArray();
      const buffer = gl.createBuffer();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      const stride = sizes.reduce((a, b) => a + b, 0) * 4;
      let offset = 0;
      sizes.forEach((size, location) => {
        gl.enableVertexAttribArray(location);
        gl.vertexAttribPointer(location, size, gl.FLOAT, false, stride, offset);
        gl.vertexAttribDivisor(location, 1);
        offset += size * 4;
      });
      gl.bindVertexArray(null);
      return { vao, buffer };
    };
    ({ vao: this.#ribbonVao, buffer: this.#ribbonBuffer } = layout([4, 3, 2, 4, 3]));
    ({ vao: this.#headVao, buffer: this.#headBuffer } = layout([4, 4]));
  }

  update({ now }: Frame): boolean {
    this.#active = this.#tracks.filter(({ times, pace }) => {
      const [first = 0, last = 0] = [times[0], times.at(-1)];
      return now >= first && now <= last + LINGER * pace;
    });
    this.heads = this.#active.map((t) => ({
      id: t.id,
      title: t.title,
      mercator: onTheMap(position(t, now).at),
    }));
    return this.visible && this.#active.length > 0;
  }

  render(gl: Gl, args: CustomRenderMethodInput, { now, wall, ratio, zoom, still }: Frame): void {
    if (!this.visible || !this.#ribbon || !this.#head || this.#active.length === 0) return;
    if (this.#dirty) this.#upload(gl);
    flat(gl);
    const common = (program: Program) =>
      program
        .use(args)
        .float('u_viewport', gl.drawingBufferWidth, gl.drawingBufferHeight)
        .float('u_ratio', ratio)
        .float('u_zoom', zoom);
    common(this.#ribbon)
      .float('u_now', ...dayAndPart(now))
      .float('u_wall', still ? 0 : wall)
      .float('u_fade', 0.22);
    gl.bindVertexArray(this.#ribbonVao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.#segments);

    const heads = this.#active.flatMap((t) => {
      const { at, before } = position(t, now);
      const turns = Math.floor(at[0]);
      const left = Math.min(1, (LINGER - (now - (t.times.at(-1) ?? now)) / t.pace) / (LINGER - 1));
      const size = t.width * (t.dashed ? 1.5 : 1) * left;
      return [at[0] - turns, at[1], before[0] - turns, before[1], ...t.color, size];
    });
    common(this.#head);
    gl.bindVertexArray(this.#headVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.#headBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, Float32Array.from(heads), gl.DYNAMIC_DRAW);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, heads.length / 8);
    gl.bindVertexArray(null);
  }

  #upload(gl: Gl): void {
    const data: number[] = [];
    for (const { points, times, lengths, color, width, dashed, pace } of this.#tracks) {
      const end = times.at(-1) ?? 0;
      for (let i = 0; i < points.length - 1; i++) {
        const [a, b] = [points[i] as [number, number], points[i + 1] as [number, number]];
        const between = (values: number[], u: number) =>
          (values[i] ?? 0) + ((values[i + 1] ?? 0) - (values[i] ?? 0)) * u;
        for (const { from, to, start, stop } of cutAtTheEdge(a, b)) {
          data.push(...from, ...to);
          const [day, first] = dayAndPart(between(times, start));
          data.push(day, first, between(times, stop) - day);
          data.push(between(lengths, start), between(lengths, stop));
          data.push(...color, width, dashed ? 1 : 0, end - day, pace);
        }
      }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.#ribbonBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, Float32Array.from(data), gl.STATIC_DRAW);
    this.#segments = data.length / STRIDE;
    this.#dirty = false;
  }
}

/**
 * The graphics card counts with seven digits, and the number of the day takes up to six of them.
 * So the hours and minutes of a flight travel on their own.
 */
export function dayAndPart(t: number): [day: number, part: number] {
  const day = Math.floor(t);
  return [day, t - day];
}

/** A trail that fades within days shows a campaign well, but nothing of three years at sea. */
export function paceOf(times: number[]): number {
  return Math.max(1, ((times.at(-1) ?? 0) - (times[0] ?? 0)) / 30);
}

/** Without the part in brackets that tells namesakes apart. */
const shortName = (name: I18nText): I18nText =>
  Object.fromEntries(
    Object.entries(name).map(([k, v]) => [k, v?.replace(/ \(.*\)$/, '')]),
  ) as I18nText;

type Stop = { t: number; m: [number, number] };

/**
 * From Japan to Hawaii one sails across the date line, not around the other side of the world.
 * Behind the line the way simply counts on, beyond the edge of the map.
 */
export function theShortWay(stops: Stop[]): Stop[] {
  let turns = 0;
  return stops.map(({ t, m }, i) => {
    const before = stops[i - 1];
    if (before) turns -= Math.round(m[0] - before.m[0]);
    return { t, m: [m[0] + turns, m[1]] };
  });
}

const onTheMap = ([x, y]: [number, number]): [number, number] => [x - Math.floor(x), y];

/** A piece of the way that crosses the edge of the map ends there and goes on at the other edge. */
export function cutAtTheEdge(a: [number, number], b: [number, number]) {
  const [first, last] = [Math.floor(a[0]), Math.floor(b[0])];
  const piece = (turns: number, start: number, stop: number) => {
    const at = (u: number): [number, number] => [
      a[0] + (b[0] - a[0]) * u - turns,
      a[1] + (b[1] - a[1]) * u,
    ];
    return { from: at(start), to: at(stop), start, stop };
  };
  if (first === last) return [piece(first, 0, 1)];
  const edge = (Math.max(first, last) - a[0]) / (b[0] - a[0]);
  return [piece(first, 0, edge), piece(last, edge, 1)];
}

/** Centripetal Catmull-Rom: passes every documented stop and does not overshoot. */
function smooth(stops: Stop[]): {
  points: [number, number][];
  times: number[];
} {
  const points: [number, number][] = [];
  const times: number[] = [];
  const STEPS = 14;
  for (let i = 0; i < stops.length - 1; i++) {
    const p1 = stops[i] as (typeof stops)[number];
    const p2 = stops[i + 1] as (typeof stops)[number];
    const p0 = stops[i - 1] ?? p1;
    const p3 = stops[i + 2] ?? p2;
    for (let k = 0; k < STEPS; k++) {
      const u = k / STEPS;
      const at = (axis: 0 | 1) => {
        const [a, b, c, d] = [p0.m[axis], p1.m[axis], p2.m[axis], p3.m[axis]];
        return b + 0.5 * u * (c - a + u * (2 * a - 5 * b + 4 * c - d + u * (3 * (b - c) + d - a)));
      };
      points.push([at(0), at(1)]);
      times.push(p1.t + (p2.t - p1.t) * u);
    }
  }
  const last = stops.at(-1);
  if (last) {
    points.push(last.m);
    times.push(last.t);
  }
  return { points, times };
}

function position(track: Track, now: number): { at: [number, number]; before: [number, number] } {
  const { points, times } = track;
  let i = 1;
  while (i < times.length - 1 && (times[i] ?? 0) < now) i++;
  const [a, b] = [points[i - 1] as [number, number], points[i] as [number, number]];
  const [ta, tb] = [times[i - 1] ?? 0, times[i] ?? 1];
  const u = Math.max(0, Math.min(1, (now - ta) / (tb - ta || 1)));
  const at: [number, number] = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
  // Looking back over a few steps keeps the arrow from twitching.
  const before = points[Math.max(0, i - 3)] as [number, number];
  return { at, before: u < 0.02 && i === 1 ? [2 * a[0] - b[0], 2 * a[1] - b[1]] : before };
}
