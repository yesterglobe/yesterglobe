import { flat, Program, SCREEN_VERTEX, texture } from '../gl.ts';

type Gl = WebGL2RenderingContext;
type Size = [number, number];

interface Sheet {
  target: WebGLFramebuffer;
  picture: WebGLTexture;
  size: Size;
}

/** Halves a picture. Thirteen looks, so that single lights do not flicker. */
const DOWN = `
  in vec2 v_uv;
  out vec4 o_color;
  uniform sampler2D u_picture;
  uniform vec2 u_texel;
  uniform float u_first;
  vec3 at(float x, float y) {
    vec3 c = min(textureLod(u_picture, v_uv + vec2(x, y) * u_texel, 0.0).rgb, vec3(40.0));
    // One bright pixel must not outshine all others.
    return u_first > 0.5 ? c / (1.0 + max(c.r, max(c.g, c.b)) * 0.25) : c;
  }
  void main() {
    vec3 c = at(0.0, 0.0) * 0.125;
    c += (at(-1.0, -1.0) + at(1.0, -1.0) + at(-1.0, 1.0) + at(1.0, 1.0)) * 0.125;
    c += (at(-2.0, 0.0) + at(2.0, 0.0) + at(0.0, -2.0) + at(0.0, 2.0)) * 0.0625;
    c += (at(-2.0, -2.0) + at(2.0, -2.0) + at(-2.0, 2.0) + at(2.0, 2.0)) * 0.03125;
    o_color = vec4(c, 1.0);
  }`;

const UP = `
  in vec2 v_uv;
  out vec4 o_color;
  uniform sampler2D u_picture;
  uniform vec2 u_texel;
  uniform float u_much;
  void main() {
    vec3 c = vec3(0.0);
    for (int x = -1; x <= 1; x++)
      for (int y = -1; y <= 1; y++)
        c += textureLod(u_picture, v_uv + vec2(x, y) * u_texel, 0.0).rgb
          * float((2 - abs(x)) * (2 - abs(y))) / 16.0;
    o_color = vec4(c * u_much, 1.0);
  }`;

const DEVELOP = `
  in vec2 v_uv;
  out vec4 o_color;
  uniform sampler2D u_picture;
  uniform sampler2D u_glow;
  uniform float u_expose;
  uniform float u_spread;
  uniform float u_fade;
  uniform vec2 u_size;
  float hash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  // After Hable: dark parts keep their colour, bright ones do not burn out.
  vec3 film(vec3 x) {
    return ((x * (0.22 * x + 0.03) + 0.002) / (x * (0.22 * x + 0.3) + 0.06)) - 0.0333;
  }
  void main() {
    vec3 c = textureLod(u_picture, v_uv, 0.0).rgb + textureLod(u_glow, v_uv, 0.0).rgb * u_spread;
    c = max(vec3(0.0), film(c * u_expose)) / film(vec3(9.0));
    vec2 d = (v_uv - 0.5) * vec2(min(1.2, u_size.x / u_size.y), 1.0);
    c *= 1.0 - 0.36 * smoothstep(0.3, 1.0, length(d));
    c = pow(c, vec3(1.0 / 2.2)) * u_fade;
    // A little noise hides the steps between nearly black and black.
    float n = hash(gl_FragCoord.xy) + hash(gl_FragCoord.yx + 37.0) - 1.0;
    o_color = vec4(c + n / 255.0, 1.0);
  }`;

const STEPS = 6;

/**
 * Turns light into a picture. The night needs more steps than a screen has: a lit window is a
 * thousand times brighter than the sea beside it.
 */
export class Darkroom {
  readonly #gl: Gl;
  readonly #down: Program;
  readonly #up: Program;
  readonly #develop: Program;
  /** Without this the numbers of a picture end at 1. */
  readonly #deep: boolean;
  readonly #samples: number;
  #size: Size = [0, 0];
  #raw: { target: WebGLFramebuffer; color: WebGLRenderbuffer; depth: WebGLRenderbuffer } | null =
    null;
  #scene: Sheet | null = null;
  #mirror: (Sheet & { depth: WebGLRenderbuffer }) | null = null;
  #glow: Sheet[] = [];

  constructor(gl: Gl) {
    this.#gl = gl;
    this.#deep = gl.getExtension('EXT_color_buffer_float') !== null;
    gl.getExtension('OES_texture_float_linear');
    this.#down = new Program(gl, SCREEN_VERTEX, DOWN);
    this.#up = new Program(gl, SCREEN_VERTEX, UP);
    this.#develop = new Program(gl, SCREEN_VERTEX, DEVELOP);
    const most = gl.getInternalformatParameter(
      gl.RENDERBUFFER,
      this.#deep ? gl.RGBA16F : gl.RGBA8,
      gl.SAMPLES,
    ) as Int32Array;
    this.#samples = Math.min(4, most[0] ?? 0);
  }

  /** What the water shows, with half of the pixels. */
  get mirror(): WebGLTexture | null {
    return this.#mirror?.picture ?? null;
  }

  /** Opens the shutter for the reflection. */
  reflect(size: Size): Size {
    this.#fit(size);
    const gl = this.#gl;
    const mirror = this.#mirror;
    if (!mirror) return size;
    gl.bindFramebuffer(gl.FRAMEBUFFER, mirror.target);
    this.#blank(mirror.size);
    return mirror.size;
  }
  /** And for the scene itself. */
  expose(): void {
    const gl = this.#gl;
    if (!this.#raw) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.#raw.target);
    this.#blank(this.#size);
  }
  #blank(size: Size): void {
    const gl = this.#gl;
    gl.viewport(0, 0, ...size);
    gl.depthMask(true);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  }

  /** `glow` is how much of the light spreads around what shines. */
  develop({ expose, glow, fade }: { expose: number; glow: number; fade: number }): void {
    const gl = this.#gl;
    const [raw, scene] = [this.#raw, this.#scene];
    if (!raw || !scene) return;
    const [w, h] = this.#size;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, raw.target);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, scene.target);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    flat(gl);
    gl.disable(gl.BLEND);
    let from: Sheet = scene;
    this.#down.use();
    for (const [i, to] of this.#glow.entries()) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.target);
      gl.viewport(0, 0, ...to.size);
      this.#down
        .texture('u_picture', 0, gl.TEXTURE_2D, from.picture)
        .float('u_texel', 1 / from.size[0], 1 / from.size[1])
        .float('u_first', i === 0 ? 1 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      from = to;
    }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    this.#up.use();
    for (let i = this.#glow.length - 1; i > 0; i--) {
      const [small, large] = [this.#glow[i], this.#glow[i - 1]];
      if (!small || !large) continue;
      gl.bindFramebuffer(gl.FRAMEBUFFER, large.target);
      gl.viewport(0, 0, ...large.size);
      this.#up
        .texture('u_picture', 0, gl.TEXTURE_2D, small.picture)
        .float('u_texel', 1 / small.size[0], 1 / small.size[1])
        .float('u_much', 0.72);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    this.#develop
      .use()
      .texture('u_picture', 0, gl.TEXTURE_2D, scene.picture)
      .texture('u_glow', 1, gl.TEXTURE_2D, this.#glow[0]?.picture ?? scene.picture)
      .float('u_expose', expose)
      .float('u_spread', glow)
      .float('u_fade', fade)
      .float('u_size', w, h);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  #fit(size: Size): void {
    if (size[0] === this.#size[0] && size[1] === this.#size[1]) return;
    this.#clear();
    this.#size = size;
    const gl = this.#gl;
    const format = this.#deep ? gl.RGBA16F : gl.RGBA8;
    const buffer = (kind: number, samples: number, [w, h]: Size): WebGLRenderbuffer => {
      const it = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, it);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, kind, w, h);
      return it;
    };
    const target = gl.createFramebuffer();
    const color = buffer(format, this.#samples, size);
    const depth = buffer(gl.DEPTH_COMPONENT24, this.#samples, size);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, color);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    this.#raw = { target, color, depth };
    this.#scene = this.#sheet(size);
    const half: Size = [Math.max(1, Math.ceil(size[0] / 2)), Math.max(1, Math.ceil(size[1] / 2))];
    const sheet = this.#sheet(half);
    const below = buffer(gl.DEPTH_COMPONENT24, 0, half);
    gl.bindFramebuffer(gl.FRAMEBUFFER, sheet.target);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, below);
    this.#mirror = { ...sheet, depth: below };
    let [w, h] = size;
    for (let i = 0; i < STEPS && Math.min(w, h) > 8; i++) {
      [w, h] = [Math.ceil(w / 2), Math.ceil(h / 2)];
      this.#glow.push(this.#sheet([w, h]));
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  #sheet(size: Size): Sheet {
    const gl = this.#gl;
    const picture = texture(gl, gl.TEXTURE_2D, gl.LINEAR);
    if (this.#deep)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, ...size, 0, gl.RGBA, gl.HALF_FLOAT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, ...size, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const target = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, picture, 0);
    return { target, picture, size };
  }

  #clear(): void {
    const gl = this.#gl;
    if (this.#raw) {
      gl.deleteFramebuffer(this.#raw.target);
      gl.deleteRenderbuffer(this.#raw.color);
      gl.deleteRenderbuffer(this.#raw.depth);
    }
    for (const sheet of [this.#scene, this.#mirror, ...this.#glow]) {
      if (!sheet) continue;
      gl.deleteFramebuffer(sheet.target);
      gl.deleteTexture(sheet.picture);
    }
    if (this.#mirror) gl.deleteRenderbuffer(this.#mirror.depth);
    this.#glow = [];
  }
}
