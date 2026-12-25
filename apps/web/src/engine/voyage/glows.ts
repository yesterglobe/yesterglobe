import { Program } from '../gl.ts';

type Gl = WebGL2RenderingContext;

const VERTEX = `
  uniform vec4 u_line;        // from and to, in pixels from the middle
  uniform float u_wide;
  uniform vec2 u_size;
  out vec2 v_at;
  void main() {
    vec2 way = u_line.zw - u_line.xy;
    float l = length(way);
    way = l > 0.01 ? way / l : vec2(1.0, 0.0);
    vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
    v_at = vec2(corner.x, corner.y * 2.0 - 1.0);
    float cap = l > 0.01 ? 0.0 : u_wide;
    vec2 p = mix(u_line.xy - way * cap, u_line.zw + way * cap, corner.x) + vec2(-way.y, way.x) * v_at.y * u_wide;
    gl_Position = vec4(p / u_size, 0.0, 1.0);
  }`;

const FRAGMENT = `
  in vec2 v_at;
  out vec4 o_color;
  uniform vec3 u_color;
  uniform float u_much;
  uniform int u_kind;
  uniform float u_core;       // radius of the bright middle, as a share of the whole
  uniform float u_time;
  void main() {
    if (u_kind == 1) {
      // A flame: narrow at the engine, wide and thin behind it.
      float w = 0.16 + 0.84 * pow(v_at.x, 0.6);
      float side = abs(v_at.y) / w;
      float body = exp(-side * side * 3.2) * (1.0 - smoothstep(0.55, 1.0, v_at.x));
      float flicker = 0.9 + 0.1 * sin(u_time * 47.0 + v_at.x * 19.0);
      float hot = exp(-v_at.x * 5.0) * exp(-side * side * 5.0);
      vec3 color = mix(u_color, vec3(1.0, 0.97, 0.88), clamp(hot * 1.6, 0.0, 1.0));
      float a = clamp(body * (0.35 + 1.3 * exp(-v_at.x * 3.4)) * flicker, 0.0, 1.0) * u_much;
      o_color = vec4(color * a, a * 0.35);
      return;
    }
    vec2 p = vec2(v_at.x * 2.0 - 1.0, v_at.y);
    float d = length(p);
    float core = 1.0 - smoothstep(u_core * 0.75, u_core * 1.25, d);
    float halo = pow(max(0.0, 1.0 - d), 2.6) * 0.5;
    vec3 color = mix(u_color, vec3(1.0), core * 0.75) * (core + halo) * u_much;
    o_color = vec4(color, max(core, halo * 0.25) * u_much);
  }`;

export interface Glow {
  /** Pixels from the middle of the picture. A flame has a second end. */
  at: [number, number];
  to?: [number, number];
  /** Half of its width in pixels. */
  wide: number;
  color: readonly number[];
  much: number;
  core?: number;
}

/** Draws what only shines: ships far away, flames and the Sun. */
export class Glows {
  readonly #gl: Gl;
  readonly #program: Program;

  constructor(gl: Gl) {
    this.#gl = gl;
    this.#program = new Program(gl, VERTEX, FRAGMENT);
  }

  draw(glows: Glow[], size: [number, number], wall: number): void {
    if (glows.length === 0) return;
    const gl = this.#gl;
    const program = this.#program
      .use()
      .float('u_size', size[0] / 2, size[1] / 2)
      .float('u_time', wall % 1000);
    for (const { at, to, wide, color, much, core } of glows) {
      program
        .float('u_line', ...at, ...(to ?? at))
        .float('u_wide', wide)
        .float('u_color', ...color)
        .float('u_much', much)
        .float('u_core', core ?? 0.18)
        .int('u_kind', to ? 1 : 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  }
}
