import type { CustomRenderMethodInput } from 'maplibre-gl';

type Gl = WebGL2RenderingContext;

/** Compiles once per projection variant and keeps uniform locations. */
export class Program {
  #gl: Gl;
  #vertex: string;
  #fragment: string;
  #variants = new Map<
    string,
    { program: WebGLProgram; locations: Map<string, WebGLUniformLocation | null> }
  >();
  #current: { program: WebGLProgram; locations: Map<string, WebGLUniformLocation | null> } | null =
    null;

  /** Attribute locations are fixed with layout(location = n) in the sources. */
  constructor(gl: Gl, vertex: string, fragment: string) {
    this.#gl = gl;
    this.#vertex = vertex;
    this.#fragment = fragment;
  }

  /** With `args`, the vertex shader may call MapLibre's projectTile() with mercator 0..1. */
  use(args?: CustomRenderMethodInput): this {
    const gl = this.#gl;
    const key = args?.shaderData.variantName ?? 'screen';
    let entry = this.#variants.get(key);
    if (!entry) {
      const prelude = args
        ? `${args.shaderData.vertexShaderPrelude}\n${args.shaderData.define}\n`
        : '';
      const head = '#version 300 es\nprecision highp float;\nprecision highp int;\n';
      const program = link(
        gl,
        `${head}${prelude}${this.#vertex}`,
        `${head}precision highp sampler2DArray;\nprecision highp sampler3D;\n${this.#fragment}`,
      );
      entry = { program, locations: new Map() };
      this.#variants.set(key, entry);
    }
    this.#current = entry;
    // biome-ignore lint/correctness/useHookAtTopLevel: WebGL, not React.
    gl.useProgram(entry.program);
    if (args) {
      const p = args.defaultProjectionData;
      gl.uniformMatrix4fv(this.at('u_projection_matrix'), false, p.mainMatrix as Float32List);
      gl.uniformMatrix4fv(
        this.at('u_projection_fallback_matrix'),
        false,
        p.fallbackMatrix as Float32List,
      );
      gl.uniform4f(this.at('u_projection_tile_mercator_coords'), ...p.tileMercatorCoords);
      gl.uniform4f(this.at('u_projection_clipping_plane'), ...p.clippingPlane);
      gl.uniform4f(this.at('u_projection_tile_origin'), ...p.tileOrigin);
      gl.uniform2f(this.at('u_projection_tile_origin_position'), ...p.tileOriginPosition);
      gl.uniform1f(this.at('u_projection_transition'), p.projectionTransition);
    }
    return this;
  }

  at(name: string): WebGLUniformLocation | null {
    const current = this.#current;
    if (!current) throw new Error('use() the program first');
    let location = current.locations.get(name);
    if (location === undefined) {
      location = this.#gl.getUniformLocation(current.program, name);
      current.locations.set(name, location);
    }
    return location;
  }

  float(name: string, ...v: number[]): this {
    const gl = this.#gl;
    const at = this.at(name);
    if (v.length === 1) gl.uniform1f(at, v[0] ?? 0);
    else if (v.length === 2) gl.uniform2f(at, v[0] ?? 0, v[1] ?? 0);
    else if (v.length === 3) gl.uniform3f(at, v[0] ?? 0, v[1] ?? 0, v[2] ?? 0);
    else gl.uniform4f(at, v[0] ?? 0, v[1] ?? 0, v[2] ?? 0, v[3] ?? 0);
    return this;
  }
  int(name: string, v: number): this {
    this.#gl.uniform1i(this.at(name), v);
    return this;
  }
  texture(name: string, unit: number, target: number, texture: WebGLTexture | null): this {
    const gl = this.#gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(target, texture);
    gl.uniform1i(this.at(name), unit);
    return this;
  }
}

function link(gl: Gl, vertex: string, fragment: string): WebGLProgram {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type) as WebGLShader;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) {
      throw new Error(`Shader: ${gl.getShaderInfoLog(shader)}`);
    }
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
    throw new Error(`Program: ${gl.getProgramInfoLog(program)}`);
  }
  return program;
}

/** One triangle that covers the screen. */
export const SCREEN_VERTEX = `
  out vec2 v_uv;
  void main() {
    vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
    v_uv = p * 0.5 + 0.5;
    gl_Position = vec4(p, 0.0, 1.0);
  }`;

/** MapLibre leaves culling, depth and stencil in whatever state it last needed. */
export function flat(gl: Gl): void {
  gl.disable(gl.DEPTH_TEST);
  gl.disable(gl.STENCIL_TEST);
  gl.disable(gl.CULL_FACE);
  gl.depthMask(false);
  gl.colorMask(true, true, true, true);
  gl.enable(gl.BLEND);
  gl.blendEquation(gl.FUNC_ADD);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
}

export function texture(gl: Gl, target: number, filter: number): WebGLTexture {
  const t = gl.createTexture();
  gl.bindTexture(target, t);
  gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(target, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(target, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
  return t;
}

export type Rgb = [number, number, number];
export function rgb(hex: string): Rgb {
  const n = Number.parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
export const hex = (c: Rgb) =>
  `#${c
    .map((v) =>
      Math.round(Math.max(0, Math.min(1, v)) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
export const mix = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

export function toMercator(lon: number, lat: number): [number, number] {
  return [
    (lon + 180) / 360,
    0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI),
  ];
}
export function fromMercator(x: number, y: number): [number, number] {
  return [x * 360 - 180, (Math.atan(Math.exp((0.5 - y) * 2 * Math.PI)) * 360) / Math.PI - 90];
}
