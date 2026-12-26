import type { Camera } from '../camera.ts';
import { Program } from '../gl.ts';
import { CORNER } from '../mesh.ts';
import { type Axes, dot, sub, type Vec } from '../vector.ts';
import { BUILD, type Shape } from './forms.ts';

type Gl = WebGL2RenderingContext;

/** Metres in front of the eye between which things have a shape. Further away they are lights. */
const NEAR = 0.4;
const FAR = 40_000;

const VERTEX = `
  layout(location = 0) in vec3 a_at;
  layout(location = 1) in vec3 a_normal;
  layout(location = 2) in vec3 a_color;
  layout(location = 3) in float a_shine;
  layout(location = 4) in float a_limb;
  uniform mat3 u_turn;
  uniform vec3 u_at;          // from the eye, in metres
  uniform mat3 u_camera;
  uniform vec2 u_tan;
  uniform vec2 u_shift;
  uniform float u_swing;
  uniform vec4 u_ground;      // straight up, and the height above the ground
  uniform vec3 u_sun;
  uniform int u_shadow;
  out vec3 v_normal;
  out vec3 v_color;
  out vec3 v_view;
  out float v_shine;
  void main() {
    vec3 p = a_at, n = a_normal;
    if (a_limb != 0.0) {
      float pivot = abs(a_limb) > 1.5 ? 1.42 : 0.92;
      float angle = sin(u_swing) * 0.42 * sign(a_limb);
      float c = cos(angle), s = sin(angle);
      p.z -= pivot;
      p.xz = mat2(c, s, -s, c) * p.xz;
      n.xz = mat2(c, s, -s, c) * n.xz;
      p.z += pivot;
    }
    vec3 w = u_turn * p;
    if (u_shadow == 1) w -= u_sun * ((u_ground.w + dot(u_ground.xyz, w)) / dot(u_sun, u_ground.xyz));
    w += u_at;
    vec3 c = transpose(u_camera) * w;
    float depth = (c.z * ${(FAR + NEAR).toFixed(1)} - ${(2 * FAR * NEAR).toFixed(1)}) / ${(FAR - NEAR).toFixed(1)};
    gl_Position = vec4(c.xy / u_tan + u_shift * c.z, depth, c.z);
    v_normal = u_turn * n;
    v_color = a_color;
    v_shine = a_shine;
    v_view = w;
  }`;

const FRAGMENT = `
  in vec3 v_normal;
  in vec3 v_color;
  in vec3 v_view;
  in float v_shine;
  out vec4 o_color;
  uniform int u_shadow;
  uniform vec3 u_sun;
  uniform vec4 u_ground;
  uniform float u_lit;
  uniform float u_soft;       // light that comes from all sides
  uniform float u_fade;
  void main() {
    if (u_shadow == 1) { o_color = vec4(0.0, 0.0, 0.0, 0.94 * u_fade); return; }
    vec3 n = normalize(v_normal);
    vec3 eye = -normalize(v_view);
    if (dot(n, eye) < 0.0) n = -n;
    float sun = max(0.0, dot(n, u_sun)) * u_lit;
    // The bright ground lights what hangs above it from below.
    float below = 0.5 - 0.5 * dot(n, u_ground.xyz);
    vec3 half_ = normalize(u_sun + eye);
    float glint = pow(max(0.0, dot(n, half_)), 26.0) * v_shine * u_lit * step(0.0, dot(n, u_sun));
    vec3 color = v_color * (sun * 1.12 + u_soft * (0.55 + 0.75 * below)) + vec3(1.0, 0.95, 0.85) * glint * 0.8;
    o_color = vec4(min(color, 1.0), 1.0) * u_fade;
  }`;

export interface Item {
  shape: Shape;
  /** Metres from the eye, along the axes in which the camera is given. */
  at: Vec;
  /** Front, left and roof. */
  axes: Axes;
  /** Metres above the ground, for whoever throws a shadow. */
  high: number | null;
  /** 1 in the sun, 0 in the shadow of something bigger. */
  lit: number;
  swing: number;
}

export interface Light {
  sun: Vec;
  up: Vec;
  soft: number;
  fade: number;
}

/** Draws what has a shape: ships, people and what they put up. */
export class Models {
  readonly #gl: Gl;
  readonly #program: Program;
  readonly #shapes = new Map<Shape, { array: WebGLVertexArrayObject; count: number }>();

  constructor(gl: Gl) {
    this.#gl = gl;
    this.#program = new Program(gl, VERTEX, FRAGMENT);
  }

  draw(items: Item[], camera: Camera, light: Light): void {
    if (items.length === 0) return;
    const gl = this.#gl;
    const [right, up, ahead] = camera.axes;
    const program = this.#program
      .use()
      .float('u_tan', ...camera.tan)
      .float('u_shift', ...camera.shift)
      .float('u_sun', ...light.sun)
      .float('u_soft', light.soft)
      .float('u_fade', light.fade);
    gl.uniformMatrix3fv(program.at('u_camera'), false, [...right, ...up, ...ahead]);
    if (dot(light.sun, light.up) > 0.03) {
      // Where two shadows meet it does not get any darker.
      gl.enable(gl.STENCIL_TEST);
      gl.clear(gl.STENCIL_BUFFER_BIT);
      gl.stencilFunc(gl.EQUAL, 0, 255);
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
      program.int('u_shadow', 1);
      for (const item of items) if (item.high !== null) this.#one(program, item, light.up);
      gl.disable(gl.STENCIL_TEST);
    }
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    program.int('u_shadow', 0);
    for (const item of items) this.#one(program, item, light.up);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.bindVertexArray(null);
  }

  #one(program: Program, item: Item, up: Vec): void {
    const gl = this.#gl;
    const { array, count } = this.#shape(item.shape);
    program
      .float('u_at', ...item.at)
      .float('u_ground', ...up, item.high ?? 0)
      .float('u_lit', item.lit)
      .float('u_swing', item.swing);
    gl.uniformMatrix3fv(program.at('u_turn'), false, item.axes.flat());
    gl.bindVertexArray(array);
    gl.drawArrays(gl.TRIANGLES, 0, count);
  }

  #shape(name: Shape) {
    let shape = this.#shapes.get(name);
    if (shape) return shape;
    const gl = this.#gl;
    const { data } = BUILD[name]();
    const array = gl.createVertexArray();
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    let offset = 0;
    for (const [i, size] of [3, 3, 3, 1, 1].entries()) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, size, gl.FLOAT, false, CORNER * 4, offset * 4);
      offset += size;
    }
    shape = { array, count: data.length / CORNER };
    this.#shapes.set(name, shape);
    return shape;
  }
}

/** Metres from the eye to a place in kilometres. */
export const metres = (p: Vec, eye: Vec): Vec => sub(p, eye).map((x) => x * 1000) as Vec;
