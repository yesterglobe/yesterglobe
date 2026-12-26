/** Colours of the surfaces, as the photographs show them. */
export type Paint = readonly [number, number, number];
export type P3 = readonly [number, number, number];

/** Numbers of one corner: place, direction of the surface, colour, shine, limb. */
export const CORNER = 11;

/**
 * Builds simple shapes from triangles. Metres; x points to the front, z to the roof. A corner that
 * belongs to a limb swings with the steps of whoever walks.
 */
export class Mesh {
  readonly data: number[] = [];
  paint: Paint = [0.8, 0.8, 0.8];
  shine = 0.15;
  limb = 0;

  triangle(a: P3, b: P3, c: P3): this {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const;
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]] as const;
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n) || 1;
    for (const p of [a, b, c])
      this.data.push(...p, ...n.map((x) => x / l), ...this.paint, this.shine, this.limb);
    return this;
  }
  /** A curved surface over a net of places. `out` is any place on its inner side. */
  sheet(net: P3[][], out: (p: P3) => P3): this {
    const at = (i: number, k: number) => net[i]?.[k] ?? net[0]?.[0] ?? [0, 0, 0];
    const last = [net.length - 1, (net[0]?.length ?? 1) - 1] as const;
    const normal = (i: number, k: number): P3 => {
      const [a, b] = [at(Math.max(0, i - 1), k), at(Math.min(last[0], i + 1), k)];
      const [c, d] = [at(i, Math.max(0, k - 1)), at(i, Math.min(last[1], k + 1))];
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const;
      const v = [d[0] - c[0], d[1] - c[1], d[2] - c[2]] as const;
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const p = at(i, k);
      const o = out(p);
      const away = n.reduce((sum, x, j) => sum + x * ((p[j] ?? 0) - (o[j] ?? 0)), 0);
      const long = Math.hypot(...n);
      // Where the net has shrunk to a line there is no side to face.
      if (long < 1e-9) return [0, 0, 1];
      const l = long * (away < 0 ? -1 : 1);
      return n.map((x) => x / l) as unknown as P3;
    };
    const corner = (i: number, k: number) =>
      this.data.push(...at(i, k), ...normal(i, k), ...this.paint, this.shine, this.limb);
    for (let i = 0; i < last[0]; i++)
      for (let k = 0; k < last[1]; k++) {
        for (const [x, y] of [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 0],
          [1, 1],
          [0, 1],
        ] as const)
          corner(i + x, k + y);
      }
    return this;
  }
  quad(a: P3, b: P3, c: P3, d: P3): this {
    return this.triangle(a, b, c).triangle(a, c, d);
  }
  /** A thin plate that can be seen from both sides. */
  plate(a: P3, b: P3, c: P3, d: P3): this {
    return this.quad(a, b, c, d).quad(d, c, b, a);
  }
  box([x0, y0, z0]: P3, [x1, y1, z1]: P3): this {
    const p = (x: number, y: number, z: number): P3 => [x ? x1 : x0, y ? y1 : y0, z ? z1 : z0];
    return this.quad(p(0, 0, 0), p(0, 1, 0), p(1, 1, 0), p(1, 0, 0))
      .quad(p(0, 0, 1), p(1, 0, 1), p(1, 1, 1), p(0, 1, 1))
      .quad(p(0, 0, 0), p(1, 0, 0), p(1, 0, 1), p(0, 0, 1))
      .quad(p(1, 1, 0), p(0, 1, 0), p(0, 1, 1), p(1, 1, 1))
      .quad(p(0, 1, 0), p(0, 0, 0), p(0, 0, 1), p(0, 1, 1))
      .quad(p(1, 0, 0), p(1, 1, 0), p(1, 1, 1), p(1, 0, 1));
  }
  /**
   * A tube along a line, from one radius to another. With few sides it has corners, and `turn`
   * says where they are.
   */
  tube(a: P3, b: P3, r0: number, r1: number, sides = 24, ends = true, turn = 0): this {
    const way = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const;
    const l = Math.hypot(...way) || 1;
    const w = way.map((x) => x / l) as unknown as P3;
    const aside: P3 = Math.abs(w[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1];
    const d = aside[0] * w[0] + aside[1] * w[1] + aside[2] * w[2];
    const u0 = [aside[0] - w[0] * d, aside[1] - w[1] * d, aside[2] - w[2] * d];
    const ul = Math.hypot(...u0);
    const u = u0.map((x) => x / ul) as unknown as P3;
    const v: P3 = [w[1] * u[2] - w[2] * u[1], w[2] * u[0] - w[0] * u[2], w[0] * u[1] - w[1] * u[0]];
    const at = (o: P3, r: number, i: number): P3 => {
      const angle = turn + (i / sides) * Math.PI * 2;
      const [c, s] = [Math.cos(angle) * r, Math.sin(angle) * r];
      return [o[0] + u[0] * c + v[0] * s, o[1] + u[1] * c + v[1] * s, o[2] + u[2] * c + v[2] * s];
    };
    for (let i = 0; i < sides; i++) {
      this.quad(at(a, r0, i), at(a, r0, i + 1), at(b, r1, i + 1), at(b, r1, i));
      if (!ends) continue;
      if (r0 > 0) this.triangle(a, at(a, r0, i + 1), at(a, r0, i));
      if (r1 > 0) this.triangle(b, at(b, r1, i), at(b, r1, i + 1));
    }
    return this;
  }
  ball([x, y, z]: P3, r: number, sides = 10): this {
    const at = (i: number, k: number): P3 => {
      const [a, b] = [(i / sides) * 2 * Math.PI, (k / (sides / 2) - 0.5) * Math.PI];
      return [
        x + r * Math.cos(a) * Math.cos(b),
        y + r * Math.sin(a) * Math.cos(b),
        z + r * Math.sin(b),
      ];
    };
    for (let k = 0; k < sides / 2; k++)
      for (let i = 0; i < sides; i++)
        this.quad(at(i, k), at(i + 1, k), at(i + 1, k + 1), at(i, k + 1));
    return this;
  }
}
