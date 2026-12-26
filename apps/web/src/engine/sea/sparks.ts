import type { Camera } from '../camera.ts';
import { Program } from '../gl.ts';
import type { Axes, Vec } from '../vector.ts';
import { LENS, type Light, SKY } from './light.ts';
import { look } from './solids.ts';

type Gl = WebGL2RenderingContext;

const VERTEX = `
  layout(location = 0) in vec4 a_place;  // and its size in metres
  layout(location = 1) in vec4 a_color;  // and the least size in pixels, or how thick steam is
  uniform float u_pixel;                 // pixels of one metre at a distance of one metre
  uniform float u_ratio;
  uniform float u_mirrored;
  uniform float u_stars;
  uniform mat3 u_axes;
  ${LENS}
  ${SKY}
  uniform float u_kind;
  out vec3 v_color;
  out float v_thick;
  void main() {
    v_thick = a_color.a;
    vec3 p = a_place.xyz;
    v_color = a_color.rgb;
    if (u_stars > 0.5) {
      vec3 way = u_axes * p;
      gl_Position = lens(vec3(u_eye.xy, u_eye.z * u_mirror) + way * 40000.0);
      gl_Position.z = gl_Position.w * 0.9999;
      gl_PointSize = a_color.a * u_ratio;
      // Close to the horizon the air is thicker.
      v_color *= smoothstep(-0.004, 0.1, way.z) * 0.55 + smoothstep(-0.002, 0.004, way.z) * 0.45;
      v_color *= pow(1.0 - twilight(), 3.0) * (u_mirrored > 0.5 ? 0.3 : 1.0);
      if (way.z < 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    gl_Position = lens(p);
    float wide = a_place.w * u_pixel / max(0.1, gl_Position.w);
    float least = (u_kind > 0.5 ? 2.0 : a_color.a) * u_ratio;
    float size = max(least, wide);
    // What gets no smaller has to get fainter.
    v_color *= pow(clamp(wide / size, 0.0001, 1.0), 0.42);
    gl_PointSize = min(size, 900.0);
    if (u_mirrored > 0.5 && p.z < 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  }`;

const FRAGMENT = `
  in vec3 v_color;
  in float v_thick;
  out vec4 o_color;
  uniform float u_kind;
  void main() {
    float d = length(gl_PointCoord * 2.0 - 1.0);
    if (d > 1.0) discard;
    if (u_kind > 0.5) {
      float a = pow(1.0 - d * d, 1.6);
      o_color = vec4(v_color * a, a * v_thick);
      return;
    }
    float core = exp(-d * d * 9.0) + 0.16 * (1.0 - d) * (1.0 - d);
    o_color = vec4(v_color * core, 0.0);
  }`;

const FLOATS = 8;

/** Lights, stars and steam: everything that is only a point. */
export class Sparks {
  readonly #gl: Gl;
  readonly #program: Program;
  readonly #buffer: WebGLBuffer;
  readonly #vao: WebGLVertexArrayObject;
  #heaven: WebGLVertexArrayObject | null = null;
  #data = new Float32Array(FLOATS * 4096);
  #count = 0;
  #steam = 0;
  #stars = 0;

  constructor(gl: Gl) {
    this.#gl = gl;
    this.#program = new Program(gl, VERTEX, FRAGMENT);
    this.#buffer = gl.createBuffer();
    this.#vao = this.#layout(this.#buffer);
  }
  #layout(buffer: WebGLBuffer): WebGLVertexArrayObject {
    const gl = this.#gl;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    for (const i of [0, 1]) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 4, gl.FLOAT, false, FLOATS * 4, i * 16);
    }
    gl.bindVertexArray(null);
    return vao;
  }

  /** Stars as directions in the sky, with a colour and a size in pixels. */
  heaven(stars: number[]): void {
    const gl = this.#gl;
    const buffer = gl.createBuffer();
    const vao = this.#layout(buffer);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(stars), gl.STATIC_DRAW);
    this.#heaven = vao;
    this.#stars = stars.length / FLOATS;
  }

  clear(): void {
    this.#count = 0;
    this.#steam = 0;
  }
  /** A light at a place, so many metres wide and at least so many pixels. */
  add(at: Vec, size: number, color: readonly number[], least = 1.4): void {
    const needed = (this.#count + 1) * FLOATS;
    if (needed > this.#data.length) {
      const more = new Float32Array(this.#data.length * 2);
      more.set(this.#data);
      this.#data = more;
    }
    this.#data.set([...at, size, ...color.slice(0, 3), least], this.#count * FLOATS);
    this.#count++;
  }
  /** From here on the points are steam and no longer lights. */
  steam(): void {
    this.#steam = this.#count;
  }

  draw(
    camera: Camera,
    light: Light,
    mirrored: boolean,
    { pixel, ratio, axes }: { pixel: number; ratio: number; axes: Axes },
  ): void {
    const gl = this.#gl;
    const program = look(gl, this.#program.use(), camera, light, mirrored)
      .float('u_pixel', pixel)
      .float('u_ratio', ratio)
      .float('u_mirrored', mirrored ? 1 : 0);
    gl.uniformMatrix3fv(program.at('u_axes'), false, axes.flat());
    gl.enable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (this.#heaven && light.height < -4) {
      program.float('u_stars', 1).float('u_kind', 0);
      gl.bindVertexArray(this.#heaven);
      gl.drawArrays(gl.POINTS, 0, this.#stars);
    }
    program.float('u_stars', 0);
    gl.bindVertexArray(this.#vao);
    if (mirrored) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.#buffer);
      gl.bufferData(gl.ARRAY_BUFFER, this.#data.subarray(0, this.#count * FLOATS), gl.DYNAMIC_DRAW);
    }
    const steam = this.#count - this.#steam;
    if (steam > 0) {
      program.float('u_kind', 1);
      gl.drawArrays(gl.POINTS, this.#steam, steam);
    }
    if (this.#steam > 0) {
      program.float('u_kind', 0);
      gl.drawArrays(gl.POINTS, 0, this.#steam);
    }
    gl.bindVertexArray(null);
  }
}
