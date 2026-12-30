import type { CustomRenderMethodInput } from 'maplibre-gl';
import { chance } from './fire/model.ts';

type Gl = WebGL2RenderingContext;

/** What towns seen from close by have in common, whatever happens to them. */

/** Pixels to each side of a picture of clouds. */
export const CLOUD = 128;

export interface Shape {
  vao: WebGLVertexArrayObject;
  count: number;
}

/** With `corners`, each row of the data is one copy of what those corners show. */
export function shape(gl: Gl, data: Float32Array, sizes: number[], corners?: Float32Array): Shape {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const fill = (values: Float32Array, parts: number[], first: number, divisor: number) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, values, gl.STATIC_DRAW);
    const row = parts.reduce((a, b) => a + b, 0);
    let offset = 0;
    for (const [i, size] of parts.entries()) {
      gl.enableVertexAttribArray(first + i);
      gl.vertexAttribPointer(first + i, size, gl.FLOAT, false, row * 4, offset);
      gl.vertexAttribDivisor(first + i, divisor);
      offset += size * 4;
    }
    return values.length / row;
  };
  const own = corners !== undefined && corners.length > 0;
  if (own) fill(corners, [4], 0, 0);
  const count = fill(data, sizes, own ? 1 : 0, corners ? 1 : 0);
  gl.bindVertexArray(null);
  return { vao, count };
}

/** A soft pattern that repeats at its edges: its shape, and where it is thin. */
export function clouds(): Uint8Array {
  const out = new Uint8Array(CLOUD * CLOUD * 2);
  const layer = (x: number, y: number, cells: number, seed: number) => {
    const [u, v] = [(x / CLOUD) * cells, (y / CLOUD) * cells];
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const [f, g] = [u - i, v - j].map((t) => t * t * (3 - 2 * t)) as [number, number];
    const at = (a: number, b: number) => chance((a % cells) * 3.1 + seed, (b % cells) * 7.7 + seed);
    return (
      (at(i, j) * (1 - f) + at(i + 1, j) * f) * (1 - g) +
      (at(i, j + 1) * (1 - f) + at(i + 1, j + 1) * f) * g
    );
  };
  for (let y = 0; y < CLOUD; y++)
    for (let x = 0; x < CLOUD; x++) {
      const sum = (seed: number) =>
        [4, 8, 16, 32].reduce((s, cells, k) => s + layer(x, y, cells, seed + k) / 2 ** (k + 1), 0);
      out[(y * CLOUD + x) * 2] = 255 * Math.min(1, sum(1.3) * 1.06);
      out[(y * CLOUD + x) * 2 + 1] = 255 * Math.min(1, sum(40.7) * 1.06);
    }
  return out;
}

/**
 * From metres around a place to the screen. The library hands out its matrix with all
 * digits, so the large numbers cancel out before the graphics card sees them.
 */
export function local(
  args: CustomRenderMethodInput,
  { origin: [x, y], metre }: { origin: [number, number]; metre: number },
): Float32Array<ArrayBuffer> {
  const m = args.defaultProjectionData.fallbackMatrix as ArrayLike<number>;
  const at = (i: number) => m[i] ?? 0;
  return Float32Array.from({ length: 16 }, (_, i) => {
    const row = i % 4;
    if (i < 12) return (m[i] ?? 0) * metre;
    return at(row) * x + at(4 + row) * y + at(12 + row);
  });
}

export const smooth = (from: number, to: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
