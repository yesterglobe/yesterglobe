import type { Leg, VoyageFile } from '@atlas/format';

/** Kilometres, or a direction. */
export type Vec = [number, number, number];
/** Three axes, one after the other. */
export type Axes = [Vec, Vec, Vec];
/** What a place is measured from: the Earth between the stars, or the Moon that turns. */
export type Home = 'sky' | 'moon';

export const EARTH = 6371;

export const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: Vec, k: number): Vec => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: Vec, b: Vec): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const len = (a: Vec): number => Math.hypot(a[0], a[1], a[2]);
export const unit = (a: Vec): Vec => mul(a, 1 / (len(a) || 1));
export const cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const mixed = (a: Vec, b: Vec, s: number): Vec => add(mul(a, 1 - s), mul(b, s));
/** What of `a` stands at a right angle on `b`. */
export const beside = (a: Vec, b: Vec): Vec => sub(a, mul(b, dot(a, b)));
export const outward = (f: Axes, v: Vec): Vec =>
  add(add(mul(f[0], v[0]), mul(f[1], v[1])), mul(f[2], v[2]));
export const inward = (f: Axes, v: Vec): Vec => [dot(f[0], v), dot(f[1], v), dot(f[2], v)];
const axesOf = (n: number[]): Axes => [
  n.slice(0, 3) as Vec,
  n.slice(3, 6) as Vec,
  n.slice(6, 9) as Vec,
];

export interface Spot {
  home: Home;
  p: Vec;
  /** Kilometres per second: near the Moon over the ground, otherwise against the stars. */
  v: Vec;
  /** Degrees between straight up and the roof of the craft, where that is known. */
  tilt: number | null;
  /** The craft it is joined to. */
  beside: string | null;
  still: boolean;
}

/** Answers where everything is at a second of the voyage. */
export class Space {
  readonly file: VoyageFile;
  readonly #legs: Map<string, Leg[]>;
  readonly #earth: Axes;

  constructor(file: VoyageFile) {
    this.file = file;
    this.#legs = new Map(file.crafts.map(({ id, legs }) => [id, legs]));
    this.#earth = axesOf(file.earth.axes);
  }

  get length(): number {
    return Math.max(...this.file.crafts.map(({ legs }) => legs.at(-1)?.t.at(-1) ?? 0));
  }
  legs(id: string): Leg[] {
    return this.#legs.get(id) ?? [];
  }

  /** `null` before a craft exists and after it is given up. */
  craft(id: string, t: number): Spot | null {
    const legs = this.legs(id);
    const leg = legs.find((l) => t <= (l.t.at(-1) ?? 0));
    if (!leg || t < (leg.t[0] ?? 0)) return null;
    if (leg.beside) {
      const other = this.craft(leg.beside, t);
      return other && { ...other, beside: leg.beside };
    }
    let [low, high] = [0, leg.t.length - 1];
    while (high - low > 1) {
      const middle = (low + high) >> 1;
      if ((leg.t[middle] ?? 0) <= t) low = middle;
      else high = middle;
    }
    const [t0 = 0, t1 = 0] = [leg.t[low], leg.t[high]];
    const step = t1 - t0 || 1;
    const s = (t - t0) / step;
    const three = (list: number[], i: number) => list.slice(i * 3, i * 3 + 3) as Vec;
    const [a, b] = [three(leg.p, low), three(leg.p, high)];
    const [va, vb] = [three(leg.v, low), three(leg.v, high)];
    const [h0, h1] = [(1 + 2 * s) * (1 - s) ** 2, s * (1 - s) ** 2 * step];
    const [h2, h3] = [s * s * (3 - 2 * s), s * s * (s - 1) * step];
    const p = add(add(mul(a, h0), mul(va, h1)), add(mul(b, h2), mul(vb, h3)));
    // How fast this very curve is going, so that a ship always points along its way.
    const v = add(
      mul(sub(b, a), (6 * s * (1 - s)) / step),
      add(mul(va, (1 - s) * (1 - 3 * s)), mul(vb, s * (3 * s - 2))),
    );
    return {
      home: leg.frame,
      p,
      v,
      tilt: leg.tilt ? (leg.tilt[low] ?? 0) * (1 - s) + (leg.tilt[high] ?? 0) * s : null,
      beside: null,
      still: len(va) + len(vb) === 0,
    };
  }

  #row(t: number) {
    const { from, step, moon } = this.file.sky;
    const x = Math.max(0, Math.min(moon.length - 1.000_001, (t - from) / step));
    const i = Math.floor(x);
    return { i, s: x - i, step };
  }
  /** The middle of the Moon, seen from the Earth. */
  moon(t: number): Vec {
    const { i, s, step } = this.#row(t);
    const [a = [], b = []] = this.file.sky.moon.slice(i, i + 2);
    const [h0, h1] = [(1 + 2 * s) * (1 - s) ** 2, s * (1 - s) ** 2 * step];
    const [h2, h3] = [s * s * (3 - 2 * s), s * s * (s - 1) * step];
    return [0, 1, 2].map(
      (k) => h0 * (a[k] ?? 0) + h1 * (a[k + 3] ?? 0) + h2 * (b[k] ?? 0) + h3 * (b[k + 3] ?? 0),
    ) as Vec;
  }
  /** Which way the Sun is. It is so far away that this is the same for everybody. */
  sun(t: number): Vec {
    const { i, s } = this.#row(t);
    const [a, b] = this.file.sky.sun.slice(i, i + 2) as [Vec, Vec];
    return unit(mixed(a, b, s));
  }
  moonAxes(t: number): Axes {
    const { i, s } = this.#row(t);
    const [a, b] = this.file.sky.axes.slice(i, i + 2) as [number[], number[]];
    const x = unit(mixed(a.slice(0, 3) as Vec, b.slice(0, 3) as Vec, s));
    const z = mixed(a.slice(6, 9) as Vec, b.slice(6, 9) as Vec, s);
    const north = unit(beside(z, x));
    return [x, cross(north, x), north];
  }
  earthAxes(t: number): Axes {
    const [x, y, z] = this.#earth;
    const turn = this.file.earth.spin * t;
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    return [add(mul(x, c), mul(y, s)), add(mul(y, c), mul(x, -s)), z];
  }

  /** From the middle of the Earth to its ground in some direction: 21 kilometres less at the poles. */
  earthRadius(way: Vec, t: number): number {
    const sin = dot(unit(way), this.earthAxes(t)[2]);
    return 1 / Math.sqrt((1 - sin * sin) / 6378.137 ** 2 + (sin * sin) / 6356.752 ** 2);
  }

  /** The same place, measured from somewhere else. */
  move(p: Vec, from: Home, to: Home, t: number): Vec {
    if (from === to) return p;
    if (from === 'moon') return add(this.moon(t), outward(this.moonAxes(t), p));
    return inward(this.moonAxes(t), sub(p, this.moon(t)));
  }
  /** The same direction. */
  turn(v: Vec, from: Home, to: Home, t: number): Vec {
    if (from === to) return v;
    return from === 'moon' ? outward(this.moonAxes(t), v) : inward(this.moonAxes(t), v);
  }

  /** Kilometres above the ground, and how far it is to both bodies. */
  distances(id: string, t: number): { height: number; earth: number; moon: number } | null {
    const spot = this.craft(id, t);
    if (!spot) return null;
    const sky = this.move(spot.p, spot.home, 'sky', t);
    const moon = len(this.move(spot.p, spot.home, 'moon', t)) - this.file.radius;
    const earth = len(sky) - this.earthRadius(sky, t);
    return { height: Math.max(0, spot.home === 'moon' ? moon : earth), earth, moon };
  }
}
