import type { Presentation, RecordSummary } from '@atlas/format';
import type { CustomRenderMethodInput } from 'maplibre-gl';
import { flat, Program, rgb, toMercator } from '../gl.ts';
import type { Frame, Layer } from '../layer.ts';

type Gl = WebGL2RenderingContext;

const MARKS = ['calm', 'clash', 'impact', 'silence'] as const;
const MOST = 700;
const STRIDE = 10;

const VERTEX = `
  layout(location = 0) in vec2 a_center;
  layout(location = 1) in vec4 a_color;
  layout(location = 2) in vec4 a_state;   // mark, age in seconds, seed, size
  uniform vec2 u_viewport;
  out vec2 v_p;
  flat out vec4 v_color;
  flat out vec4 v_state;
  void main() {
    vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
    v_p = corner;
    v_color = a_color;
    v_state = a_state;
    vec4 center = projectTile(a_center);
    // Behind the horizon the projection moves points out of clip space; keep them there.
    center.xy += corner * a_state.w / u_viewport * 2.0 * center.w;
    gl_Position = center;
  }`;

const FRAGMENT = `
  in vec2 v_p;
  flat in vec4 v_color;
  flat in vec4 v_state;
  out vec4 o_color;
  uniform float u_wall;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
  float ring(float r, float at, float width) { return 1.0 - smoothstep(0.0, width, abs(r - at)); }
  void main() {
    float r = length(v_p);
    if (r > 1.0) discard;
    float mark = v_state.x, age = v_state.y, seed = v_state.z;
    float px = 1.0 / v_state.w;
    vec3 c = v_color.rgb;
    vec4 sum = vec4(0.0);
    // Every mark arrives with one clear ring, so the eye finds it.
    float arrive = clamp(age / 0.9, 0.0, 1.0);
    sum += vec4(c, 1.0) * ring(r, 0.15 + 0.8 * (1.0 - pow(1.0 - arrive, 3.0)), px * 2.2) * (1.0 - arrive) * 0.9;

    float core = 1.0 - smoothstep(0.105, 0.105 + px * 1.6, r);
    float rim = ring(r, 0.17, px * 1.3);
    if (mark < 0.5) {
      sum += vec4(c, 1.0) * rim * 0.8;
    } else if (mark < 1.5) {
      // Clash: short flashes scattered around the place, none of them alike.
      float fire = 0.0;
      for (int i = 0; i < 5; i++) {
        float beat = floor(u_wall * 2.6 + seed * 7.0 + float(i) * 0.37);
        float phase = fract(u_wall * 2.6 + seed * 7.0 + float(i) * 0.37);
        vec2 at = vec2(hash(vec2(beat, float(i) + seed)), hash(vec2(float(i) - seed, beat))) - 0.5;
        float d = length(v_p - at * 0.95);
        fire += exp(-d * d * 260.0) * pow(1.0 - phase, 3.0) * 1.3 + exp(-d * 9.0) * pow(1.0 - phase, 4.0) * 0.22;
      }
      sum += vec4(mix(c, vec3(1.0, 0.88, 0.66), 0.6), 0.6) * fire;
      sum += vec4(c, 0.5) * exp(-r * 4.2) * 0.42;
      sum += vec4(c, 1.0) * rim * 0.9;
    } else if (mark < 2.5) {
      // Impact: rings that run outwards and thin out.
      for (int i = 0; i < 2; i++) {
        float phase = fract(u_wall * 0.42 + seed + float(i) * 0.5);
        sum += vec4(c, 0.9) * ring(r, 0.17 + phase * 0.78, px * mix(3.0, 1.0, phase)) * pow(1.0 - phase, 1.6) * 0.8;
      }
      sum += vec4(c, 0.4) * exp(-r * 4.8) * 0.4;
      sum += vec4(c, 1.0) * rim * 0.9;
    } else {
      // Silence: crimes are not effects. A small steady light and nothing else.
      sum += vec4(c, 0.5) * exp(-r * 5.5) * 0.38;
    }
    sum = sum * (1.0 - core) + vec4(mix(c, vec3(1.0), mark > 2.5 ? 0.55 : 0.25), 1.0) * core;
    float halo = (1.0 - smoothstep(0.17, 0.30, r)) * 0.5;
    sum += vec4(0.0, 0.0, 0.0, halo) * (1.0 - clamp(sum.a, 0.0, 1.0));
    o_color = clamp(sum, 0.0, 1.0) * v_color.a;
  }`;

export interface VisibleMark {
  record: RecordSummary;
  mercator: [number, number];
  opacity: number;
  /** Radius of the quad in CSS pixels; the core is about a tenth of it. */
  size: number;
}

/** Events. How long one stays depends on how fast time runs and how wide the view of time is. */
export class MarkLayer implements Layer {
  readonly id = 'marks';
  readonly below = undefined;
  visible = true;
  readonly records: () => Iterable<RecordSummary>;
  shown: VisibleMark[] = [];
  /** A record whose scene can be seen. Its mark would cover what it stands for. */
  staged: string | null = null;
  onChange: () => void = () => {};
  highlight: string | null = null;

  #presentation: Presentation;
  #born = new Map<string, number>();
  #signature = '';
  #program: Program | null = null;
  #vao: WebGLVertexArrayObject | null = null;
  #buffer: WebGLBuffer | null = null;
  #data = new Float32Array(MOST * STRIDE);
  #plane: readonly number[] = [0, 0, 0, 1];
  #globe = 0;

  constructor(presentation: Presentation, records: () => Iterable<RecordSummary>) {
    this.#presentation = presentation;
    this.records = records;
  }

  attach(_map: unknown, gl: Gl): void {
    this.#program = new Program(gl, VERTEX, FRAGMENT);
    this.#buffer = gl.createBuffer();
    this.#vao = gl.createVertexArray();
    gl.bindVertexArray(this.#vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.#buffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.#data.byteLength, gl.DYNAMIC_DRAW);
    [2, 4, 4].reduce((offset, size, location) => {
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, size, gl.FLOAT, false, STRIDE * 4, offset * 4);
      gl.vertexAttribDivisor(location, 1);
      return offset + size;
    }, 0);
    gl.bindVertexArray(null);
  }

  styleOf(kind: string): { mark: string; color: string; glyph: string } {
    const parts = kind.split('.');
    for (let n = parts.length; n > 0; n--) {
      const style = this.#presentation.marks[parts.slice(0, n).join('.')];
      if (style) return style;
    }
    return { mark: 'calm', color: '#cccccc', glyph: 'dot' };
  }

  /** Seen from far away, in space or in time, only the more important events remain. */
  least(span: number, zoom: number): number {
    if (span > 365 * 1500) return zoom < 3 ? 4 : 3;
    if (span > 365 * 150) return zoom < 2.6 ? 3 : 2;
    return zoom < 3 && span > 365 * 20 ? 2 : 1;
  }

  update({ now, speed, span, wall, zoom, still }: Frame): boolean {
    const found: VisibleMark[] = [];
    // At least two seconds of viewing, or a sliver of the visible timeline.
    const linger = Math.max(speed * 2.2, Math.min(span * 0.012, 365 * 12), 0.4);
    const least = this.least(span, zoom);
    for (const record of this.records()) {
      if (!record.at || record.start > now) continue;
      const style = this.styleOf(record.kind);
      if (style.mark === 'none') continue;
      if (record.id === this.staged) continue;
      const chosen = record.id === this.highlight;
      if (record.salience < least && !chosen) continue;
      // A war is everywhere. From close up its single point would only be in the way.
      if (zoom > 4.6 && record.kind === 'event.war' && !chosen) continue;
      const over =
        now - Math.min(record.end, record.start + Math.max(linger, record.end - record.start));
      if (over > linger && !chosen) continue;
      const opacity = chosen ? 1 : over <= 0 ? 1 : 1 - over / linger;
      const born = this.#born.get(record.id) ?? wall;
      this.#born.set(record.id, born);
      const grow = 0.72 + record.salience * 0.12 + Math.min(0.5, Math.max(0, zoom - 3) * 0.09);
      found.push({
        record,
        mercator: toMercator(record.at[0], record.at[1]),
        opacity: opacity * Math.min(1, (wall - born) * 4 + (still ? 1 : 0.15)),
        size: 40 * grow * (chosen ? 1.25 : 1),
      });
    }
    found.sort((a, b) => a.record.salience - b.record.salience || a.record.start - b.record.start);
    this.shown = found.slice(-MOST);
    if (this.#born.size > this.shown.length * 2 + 50) {
      const keep = new Set(this.shown.map((m) => m.record.id));
      for (const id of this.#born.keys()) if (!keep.has(id)) this.#born.delete(id);
    }
    const signature = [this.highlight, ...this.shown.map((m) => m.record.id)].join();
    if (signature !== this.#signature) {
      this.#signature = signature;
      this.onChange();
    }
    return this.visible && this.shown.length > 0;
  }

  render(gl: Gl, args: CustomRenderMethodInput, { ratio, wall, still }: Frame): void {
    const projection = args.defaultProjectionData;
    this.#plane = projection.clippingPlane;
    this.#globe = projection.projectionTransition;
    if (!this.visible || !this.#program || this.shown.length === 0) return;
    this.shown.forEach((m, i) => {
      const style = this.styleOf(m.record.kind);
      const born = this.#born.get(m.record.id) ?? wall;
      const mark = Math.max(0, MARKS.indexOf(style.mark as (typeof MARKS)[number]));
      const seed = (m.mercator[0] * 9973) % 1;
      this.#data.set(
        [
          ...m.mercator,
          ...rgb(style.color),
          m.opacity,
          mark,
          still ? 9 : wall - born,
          seed,
          m.size * ratio,
        ],
        i * STRIDE,
      );
    });
    flat(gl);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.#buffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.#data, 0, this.shown.length * STRIDE);
    this.#program
      .use(args)
      .float('u_viewport', gl.drawingBufferWidth, gl.drawingBufferHeight)
      .float('u_wall', still ? 0 : wall);
    gl.bindVertexArray(this.#vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.shown.length);
    gl.bindVertexArray(null);
  }

  /** False for places on the far side of the globe. */
  facing([x, y]: [number, number]): boolean {
    if (this.#globe < 0.5) return true;
    const lon = x * Math.PI * 2 + Math.PI;
    const t = Math.exp(Math.PI - y * Math.PI * 2);
    const cos = (2 * t) / (t * t + 1);
    const p = [Math.sin(lon) * cos, (t * t - 1) / (t * t + 1), Math.cos(lon) * cos];
    const [a = 0, b = 0, c = 0, d = 0] = this.#plane;
    return (p[0] ?? 0) * a + (p[1] ?? 0) * b + (p[2] ?? 0) * c + d > 0;
  }
}
