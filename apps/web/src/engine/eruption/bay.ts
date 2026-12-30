import type { EruptionFile, SceneFile } from '@atlas/format';
import type { CustomRenderMethodInput } from 'maplibre-gl';
import { flat, Program, SCREEN_VERTEX, toMercator } from '../gl.ts';
import type { Frame } from '../layer.ts';
import { FAR } from '../layers/scene.ts';
import { type Shape, shape, smooth } from '../near.ts';
import { darkness } from '../sun.ts';
import { columnAt, gloomAt, pallAt } from './hours.ts';

type Gl = WebGL2RenderingContext;

/** Zoom level at which the town takes over. */
const NEAR = 12.7;

const PUFFS = 1100;

/** The night over land and sea. */
const NIGHT_FRAGMENT = `
  uniform float u_dark;
  uniform float u_fade;
  out vec4 o_color;
  void main() {
    float alpha = 0.62 * u_dark * u_fade;
    o_color = vec4(vec3(0.020, 0.028, 0.050) * alpha, alpha);
  }`;

/** Works on the globe and on the flat map. The library mixes up metres and parts of the world. */
const LIFT = `
  uniform float u_metre;
  vec4 lift(vec2 at, float metres) {
  #ifdef GLOBE
    vec3 ball = projectToSphere(at) * (1.0 + metres / GLOBE_RADIUS);
    vec4 round = u_projection_matrix * vec4(ball, 1.0);
    vec4 level = u_projection_fallback_matrix * vec4(at, metres * u_metre, 1.0);
    vec4 p = mix(level, round, u_projection_transition);
  #else
    vec4 p = u_projection_matrix * vec4(at, metres * u_metre, 1.0);
  #endif
    p.z = 0.0;
    return p;
  }
  uniform vec2 u_viewport;
  uniform float u_ratio;`;

/** Balls of cloud: they rise above the mountain, spread out at the top and go where the wind goes. */
const CLOUD_VERTEX = `
  ${LIFT}
  uniform vec2 u_mountain;
  uniform vec2 u_wind;
  uniform float u_high;                    // metres
  uniform float u_stem;                    // whether anything still rises
  uniform float u_age;                     // minutes since it began to rise
  uniform float u_gloom;                   // how far it has sunk and spread over the bay
  uniform float u_time;
  out vec2 v_p;
  flat out vec4 v_puff;                    // how dense, turned by, luck, how far down the glow reaches it
  flat out float v_top;
  float luck(float k) { return fract(sin(float(gl_InstanceID) * 12.9898 + k * 78.233) * 43758.5453); }
  void main() {
    v_p = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
    float part = luck(0.0);
    float wide = smoothstep(0.0, 300.0, u_age);
    vec2 at;
    float high;
    float size;
    float dense;
    float turn = luck(1.0) * 6.2832;
    vec2 round = vec2(cos(turn), sin(turn));
    if (part < 0.46) {
      // The stem.
      float up = fract(luck(2.0) + u_time * 0.045);
      high = 900.0 + up * (u_high * 0.80 - 900.0);
      float r = 260.0 + high * 0.085;
      at = round * r * sqrt(luck(3.0)) + u_wind * high * high * 5.0e-6;
      size = 520.0 + high * 0.085;
      dense = 0.82 * smoothstep(0.0, 0.04, up) * smoothstep(1.0, 0.9, up) * u_stem;
    } else if (part < 0.84) {
      // Where it is as light as the air around it, it spreads.
      float out_ = sqrt(luck(2.0));
      float reach = u_high * mix(0.26, 0.62, wide) + u_gloom * 17000.0;
      vec2 away = round * reach * out_;
      at = away * mix(vec2(1.0), vec2(1.15), wide) + u_wind * (u_high * 0.14 + reach * (0.35 + 0.95 * out_ * luck(3.0))) * (1.0 - 0.8 * u_gloom);
      high = u_high * (0.80 + 0.20 * (1.0 - out_ * out_) * luck(4.0) - 0.05 * out_);
      size = u_high * (0.075 + 0.055 * luck(5.0)) + u_gloom * 2600.0;
      dense = 0.62 * (1.0 - 0.75 * out_ * out_);
    } else {
      // What falls out of it on its way with the wind.
      float along = luck(2.0);
      float down = fract(luck(3.0) + u_time * 0.03);
      at = u_wind * (3500.0 + along * u_high * 0.95) + vec2(-u_wind.y, u_wind.x) * (luck(4.0) - 0.5) * (2500.0 + along * 11000.0);
      high = u_high * 0.80 * (1.0 - down);
      size = u_high * 0.085;
      dense = 0.17 * wide * smoothstep(0.0, 0.1, down) * (1.0 - along * 0.7);
    }
    vec2 there = u_mountain + at * u_metre;
    vec4 p = lift(there, high);
    vec4 q = lift(there, high + 100.0);
    vec4 s = lift(there + vec2(100.0 * u_metre, 0.0), high);
    float metre = max(length((q.xy / q.w - p.xy / p.w) * u_viewport), length((s.xy / s.w - p.xy / p.w) * u_viewport)) / 200.0;
    p.xy += v_p * size * metre / u_viewport * 2.0 * p.w;
    v_puff = vec4(dense, luck(6.0) * 6.28 + u_time * (luck(7.0) - 0.5) * 0.12, luck(8.0), exp(-high / 2600.0));
    v_top = high / max(u_high, 1.0);
    gl_Position = u_high > 950.0 && p.w > 0.0 ? p : vec4(2.0, 2.0, 2.0, 1.0);
  }`;
const CLOUD_FRAGMENT = `
  uniform sampler2D u_soft;
  uniform float u_dark;
  uniform float u_gloom;
  uniform float u_fade;
  in vec2 v_p;
  flat in vec4 v_puff;
  flat in float v_top;
  out vec4 o_color;
  void main() {
    float r = dot(v_p, v_p);
    if (r > 1.0) discard;
    float s = sin(v_puff.y);
    float c = cos(v_puff.y);
    vec2 soft = texture(u_soft, mat2(c, s, -s, c) * v_p * 0.25 + v_puff.z * vec2(7.0, 3.0)).rg;
    float body = smoothstep(0.26, 0.70, soft.r + (1.0 - r) * 0.45 - 0.12) * (1.0 - r);
    float lit = 0.50 + 0.38 * (v_p.y * 0.5 + 0.5) + 0.34 * soft.g + 0.14 * v_top;
    vec3 day = mix(vec3(0.80, 0.77, 0.73), vec3(0.27, 0.25, 0.24), u_gloom);
    vec3 color = mix(day, vec3(0.21, 0.21, 0.25), u_dark) * lit;
    color += vec3(1.0, 0.36, 0.10) * v_puff.w * mix(0.10, 0.85, u_dark);
    float alpha = body * v_puff.x * u_fade;
    o_color = vec4(color * alpha, alpha);
  }`;

/** The way of a hot cloud from the mountain to a place that it reached. */
const TONGUE_VERTEX = `
  layout(location = 0) in vec4 a_ends;
  layout(location = 1) in float a_minute;
  ${LIFT}
  uniform float u_minute;
  out vec2 v_p;
  out float v_seed;
  flat out float v_gone;
  flat out float v_left;
  void main() {
    vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
    vec2 way = a_ends.zw - a_ends.xy;
    vec2 aside = vec2(-way.y, way.x) * (corner.x - 0.5) * 0.62;
    v_p = vec2(corner.x * 2.0 - 1.0, corner.y * 1.12);
    v_seed = a_minute * 0.17 + corner.x * 2.0;
    v_gone = smoothstep(-6.0, 4.0, u_minute - a_minute);
    v_left = 1.0 - 0.7 * smoothstep(30.0, 480.0, u_minute - a_minute);
    gl_Position = v_gone > 0.0 ? lift(a_ends.xy + way * corner.y * 1.12 + aside, 0.0) : vec4(2.0, 2.0, 2.0, 1.0);
  }`;
const TONGUE_FRAGMENT = `
  uniform sampler2D u_soft;
  uniform float u_dark;
  uniform float u_fade;
  in vec2 v_p;
  in float v_seed;
  flat in float v_gone;
  flat in float v_left;
  out vec4 o_color;
  void main() {
    float cloud = texture(u_soft, vec2(v_p.x * 0.22, v_p.y * 0.55) + v_seed * 0.1).r;
    float side = 1.0 - smoothstep(0.35, 1.0, abs(v_p.x) + (cloud - 0.5) * 0.5 + (1.0 - v_p.y) * 0.35);
    float front = 1.0 - smoothstep(v_gone * 0.98, v_gone * 1.10, v_p.y + (cloud - 0.5) * 0.12);
    float alpha = side * front * smoothstep(0.0, 0.12, v_p.y) * 0.62 * v_left * u_fade;
    vec3 color = mix(vec3(0.66, 0.56, 0.47), vec3(0.42, 0.33, 0.28), u_dark) * (0.75 + 0.5 * cloud);
    o_color = vec4(color * alpha, alpha);
  }`;

const RING_VERTEX = `
  layout(location = 0) in vec3 a_place;    // where, and when the hot cloud came
  ${LIFT}
  uniform float u_minute;
  out vec2 v_p;
  flat out float v_gone;
  void main() {
    v_p = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
    v_gone = smoothstep(-2.0, 2.0, u_minute - a_place.z);
    vec4 p = lift(a_place.xy, 0.0);
    p.xy += v_p * 9.0 * u_ratio / u_viewport * 2.0 * p.w;
    gl_Position = p;
  }`;
const RING_FRAGMENT = `
  uniform float u_fade;
  in vec2 v_p;
  flat in float v_gone;
  out vec4 o_color;
  void main() {
    float r = length(v_p);
    if (r > 1.0) discard;
    float w = fwidth(r) * 1.2;
    float ring = 1.0 - smoothstep(0.0, w, abs(r - 0.48) - 0.07);
    float core = 1.0 - smoothstep(0.24, 0.24 + w, r);
    float dark = (1.0 - smoothstep(0.52, 0.80, r)) * 0.5;
    vec3 color = mix(vec3(0.96, 0.93, 0.86), vec3(1.0, 0.62, 0.36), v_gone);
    float bright = max(ring, core * v_gone);
    o_color = vec4(color * bright * u_fade, max(bright, dark) * u_fade);
  }`;

/** The mountain from far away: its cloud, and the places that the hot clouds reached. */
export class BayPainter {
  readonly #file: SceneFile;
  readonly #eruption: EruptionFile;
  readonly #gl: Gl;
  readonly #night: Program;
  readonly #cloud: Program;
  readonly #tongue: Program;
  readonly #ring: Program;
  readonly #tongues: Shape;
  readonly #rings: Shape;
  readonly #empty: WebGLVertexArrayObject;
  readonly #soft: WebGLTexture;
  readonly #mountain: [number, number];
  readonly #metre: number;

  constructor(gl: Gl, file: SceneFile, eruption: EruptionFile, soft: WebGLTexture) {
    const mountain = eruption.mountain.at;
    this.#gl = gl;
    this.#file = file;
    this.#eruption = eruption;
    this.#soft = soft;
    this.#mountain = toMercator(...mountain);
    this.#metre = 1 / (40075016.7 * Math.cos((mountain[1] * Math.PI) / 180));
    this.#night = new Program(gl, SCREEN_VERTEX, NIGHT_FRAGMENT);
    this.#cloud = new Program(gl, CLOUD_VERTEX, CLOUD_FRAGMENT);
    this.#tongue = new Program(gl, TONGUE_VERTEX, TONGUE_FRAGMENT);
    this.#ring = new Program(gl, RING_VERTEX, RING_FRAGMENT);
    const { reached } = eruption;
    this.#tongues = shape(
      gl,
      Float32Array.from(
        reached.flatMap(({ at, minute }) => [...this.#mountain, ...toMercator(...at), minute]),
      ),
      [4, 1],
      new Float32Array(),
    );
    this.#rings = shape(
      gl,
      Float32Array.from(reached.flatMap(({ at, minute }) => [...toMercator(...at), minute])),
      [3],
      new Float32Array(),
    );
    this.#empty = gl.createVertexArray();
  }

  /** How much of it can be seen from this far away. */
  static there(zoom: number): number {
    return smooth(FAR, FAR + 0.7, zoom) * (1 - smooth(NEAR - 0.9, NEAR, zoom));
  }

  /** Whether the cloud stands above the mountain and moves. */
  moves(now: number): boolean {
    const { km, left } = pallAt(this.#eruption, this.#minute(now));
    return km > 0 && left > 0;
  }

  #minute(now: number): number {
    return (now - this.#file.start) * 1440;
  }

  render(args: CustomRenderMethodInput, { now, wall, zoom, ratio, speed, still }: Frame): void {
    const fade = BayPainter.there(zoom);
    if (fade <= 0) return;
    const gl = this.#gl;
    const minute = this.#minute(now);
    const { column, uphill } = this.#eruption;
    const begins = column[0]?.minute ?? 0;
    const blur = Math.min(1, speed / 0.5);
    const [lon, lat] = this.#eruption.origin;
    const dark = darkness(now, lon, lat) * (1 - blur) + 0.4 * blur;
    const use = (program: Program) =>
      program
        .use(args)
        .float('u_viewport', gl.drawingBufferWidth, gl.drawingBufferHeight)
        .float('u_ratio', ratio)
        .float('u_metre', this.#metre)
        .float('u_dark', dark)
        .float('u_minute', minute)
        .float('u_fade', fade)
        .texture('u_soft', 0, gl.TEXTURE_2D, this.#soft);
    const sprites = (count: number, vao: WebGLVertexArrayObject) => {
      gl.bindVertexArray(vao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    };
    flat(gl);
    gl.bindVertexArray(this.#empty);
    const gloom = gloomAt(this.#eruption, minute);
    this.#night.use().float('u_dark', Math.max(dark, gloom)).float('u_fade', fade);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    use(this.#tongue);
    sprites(this.#tongues.count, this.#tongues.vao);
    use(this.#ring);
    sprites(this.#rings.count, this.#rings.vao);
    const { km, left } = pallAt(this.#eruption, minute);
    if (km > 0 && left > 0) {
      use(this.#cloud)
        .float('u_fade', fade * left)
        .float('u_mountain', ...this.#mountain)
        .float('u_wind', -uphill[0], -uphill[1])
        // Without the heat below it, it sinks.
        .float('u_high', km * 1000 * (0.35 + 0.65 * left))
        .float('u_stem', Math.min(1, columnAt(this.#eruption, minute) / km))
        .float('u_age', minute - begins)
        .float('u_gloom', gloom)
        .float('u_time', still ? 0 : wall % 3600);
      sprites(PUFFS, this.#empty);
    }
    gl.bindVertexArray(null);
  }
}
