import type { CustomRenderMethodInput } from 'maplibre-gl';
import { flat, Program, type Rgb, SCREEN_VERTEX } from '../gl.ts';
import type { Frame, Layer } from '../layer.ts';

type Gl = WebGL2RenderingContext;

/** Works on the ray through each pixel, so rim and halo fit the globe at any camera angle. */
const FRAGMENT = `
  in vec2 v_uv;
  out vec4 o_color;
  uniform mat4 u_inverse;
  uniform vec3 u_halo;
  uniform float u_amount;
  void main() {
    vec4 a = u_inverse * vec4(v_uv * 2.0 - 1.0, -1.0, 1.0);
    vec4 b = u_inverse * vec4(v_uv * 2.0 - 1.0, 1.0, 1.0);
    vec3 origin = a.xyz / a.w;
    vec3 ray = normalize(b.xyz / b.w - origin);
    float along = -dot(origin, ray);
    vec3 closest = origin + ray * along;
    float d = length(closest);
    // Light comes from the upper left of the viewer.
    vec2 facing = normalize((v_uv - 0.5) + 1e-5);
    float lit = 0.62 + 0.38 * dot(facing, normalize(vec2(-0.7, 0.72)));
    vec4 sum = vec4(0.0);
    if (d >= 1.0) {
      float h = d - 1.0;
      float glow = exp(-h * 26.0) * 0.85 + exp(-h * 6.5) * 0.24;
      sum = vec4(u_halo * glow * lit, glow * lit * 0.55);
    } else {
      float depth = sqrt(1.0 - d * d);
      float rim = pow(1.0 - depth, 3.4);
      float shadow = smoothstep(0.35, 1.0, d) * (1.0 - lit) * 0.95;
      sum = vec4(vec3(0.005, 0.01, 0.02) * shadow, shadow * 0.72);
      sum = sum * (1.0 - rim * 0.5) + vec4(u_halo * rim * lit * 0.85, rim * lit * 0.35);
    }
    o_color = sum * u_amount;
  }`;

export class AtmosphereLayer implements Layer {
  readonly id = 'atmosphere';
  readonly below = 'label-sea';
  visible = true;
  halo: Rgb = [0.5, 0.7, 0.9];
  #program: Program | null = null;

  attach(_map: unknown, gl: Gl): void {
    this.#program = new Program(gl, SCREEN_VERTEX, FRAGMENT);
  }
  update(): boolean {
    return false;
  }
  render(gl: Gl, args: CustomRenderMethodInput, { zoom }: Frame): void {
    const { mainMatrix, projectionTransition } = args.defaultProjectionData;
    // Close to the ground the horizon is out of sight and only haze would remain.
    const amount = projectionTransition * (1 - Math.max(0, Math.min(1, (zoom - 5) / 2)));
    if (!this.#program || amount <= 0) return;
    const inverse = invert(mainMatrix as ArrayLike<number>);
    if (!inverse) return;
    flat(gl);
    this.#program.use();
    gl.uniformMatrix4fv(this.#program.at('u_inverse'), false, inverse);
    this.#program.float('u_halo', ...this.halo).float('u_amount', amount);
    gl.bindVertexArray(null);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}

/** Gauss-Jordan in double precision; the matrix mixes very large and very small numbers. */
function invert(m: ArrayLike<number>): Float32Array | null {
  const a = Array.from({ length: 4 }, (_, r) =>
    Array.from({ length: 8 }, (_, c) => (c < 4 ? (m[c * 4 + r] ?? 0) : c - 4 === r ? 1 : 0)),
  );
  for (let c = 0; c < 4; c++) {
    let pivot = c;
    for (let r = c + 1; r < 4; r++)
      if (Math.abs(a[r]?.[c] ?? 0) > Math.abs(a[pivot]?.[c] ?? 0)) pivot = r;
    const top = a[pivot] as number[];
    const p = top[c] ?? 0;
    if (p === 0) return null;
    a[pivot] = a[c] as number[];
    a[c] = top.map((v) => v / p);
    for (let r = 0; r < 4; r++) {
      if (r === c) continue;
      const f = a[r]?.[c] ?? 0;
      a[r] = (a[r] as number[]).map((v, k) => v - f * (a[c]?.[k] ?? 0));
    }
  }
  return Float32Array.from({ length: 16 }, (_, i) => a[i % 4]?.[4 + Math.floor(i / 4)] ?? 0);
}
