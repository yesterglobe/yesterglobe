import type { Sky } from '@atlas/format';
import {
  add,
  cross,
  direction,
  type Frame,
  inward,
  mul,
  outward,
  RAD,
  sub,
  unit,
  type Vector,
} from './vector.ts';

/** Seconds of a day, and the first second of the year 2000 counted from 1970. */
const DAY = 86_400;
const J2000 = 10_957.5;
/** Radians per second against the stars. */
export const EARTH_SPIN = (360.985_647_366_29 * RAD) / DAY;

/** The mean ellipsoid that NASA used in the sixties, in kilometres. */
const EQUATOR = 6378.166;
const FLATTENING = 1 / 298.3;

/** Where Earth, Moon and Sun are at a given second, all seen from the middle of the Earth. */
export class Heavens {
  #sky: Sky;
  #from: number;

  constructor(sky: Sky) {
    this.#sky = sky;
    this.#from = Date.parse(sky.from) / 1000;
  }

  #rows(t: number) {
    const { rows, step } = this.#sky;
    const x = (t - this.#from) / step;
    const i = Math.max(0, Math.min(rows.length - 2, Math.floor(x)));
    const [a, b] = [rows[i], rows[i + 1]];
    if (!a || !b || x < 0 || x > rows.length - 1) throw new Error('The sky ends before the voyage');
    return { a, b, s: x - i, step };
  }

  /** Between two rows on a curve that keeps both places and both speeds. */
  moon(t: number): Vector {
    const { a, b, s, step } = this.#rows(t);
    return hermite(a.moon, b.moon, s, step);
  }
  sun(t: number): Vector {
    const { a, b, s } = this.#rows(t);
    return mix(a.sun, b.sun, s);
  }

  /** The axes of the Moon: they follow from the two points that Earth and Sun stand above. */
  moonFrame(t: number): Frame {
    const { a, b, s } = this.#rows(t);
    const [lon, lat, sunLon, sunLat] = a.faces.map((v, i) => {
      // The Sun wanders westward, and at 180 degrees it begins again on the other side.
      const way = ((((b.faces[i] ?? 0) - v + 540) % 360) + 360) % 360;
      return v + (way - 180) * s;
    }) as [number, number, number, number];
    const moon = this.moon(t);
    const there = triad(mul(moon, -1), sub(this.sun(t), moon));
    const here = triad(direction(lon, lat), direction(sunLon, sunLat));
    const axis = (k: 0 | 1 | 2) => outward(there, [here[0][k], here[1][k], here[2][k]]);
    return [axis(0), axis(1), axis(2)];
  }

  /** The axes of the Earth, with the slow turn of its pole since the year 2000. */
  earthFrame(t: number): Frame {
    const days = t / DAY - J2000;
    const turn = (280.460_618_37 + 360.985_647_366_29 * days) * RAD;
    const centuries = days / 36_525;
    const zeta = (2306.2181 / 3600) * RAD * centuries;
    const theta = (2004.3109 / 3600) * RAD * centuries;
    const axis = (v: Vector) => aroundZ(aroundY(aroundZ(v, turn - zeta), -theta), -zeta);
    return [axis([1, 0, 0]), axis([0, 1, 0]), axis([0, 0, 1])];
  }

  /** From the middle of a body to a place above it, in the axes of that body. */
  static place(
    body: 'earth' | 'moon',
    [lon, lat]: [number, number],
    altitude: number,
    { radius, geocentric = false }: { radius: number; geocentric?: boolean },
  ): Vector {
    const up = direction(lon, lat);
    if (body === 'moon') return mul(up, radius + altitude);
    const e2 = FLATTENING * (2 - FLATTENING);
    if (geocentric) return mul(up, EQUATOR * (1 - FLATTENING * up[2] ** 2) + altitude);
    const n = EQUATOR / Math.sqrt(1 - e2 * up[2] ** 2);
    return add([up[0] * n, up[1] * n, up[2] * n * (1 - e2)], mul(up, altitude));
  }

  /** The place and speed that somebody on the turning Moon sees. */
  onMoon(t: number, r: Vector, v: Vector, a: Vector): { p: Vector; v: Vector } {
    const seen = (dt: number) => {
      const there = add(r, add(mul(v, dt), mul(a, (dt * dt) / 2)));
      return inward(this.moonFrame(t + dt), sub(there, this.moon(t + dt)));
    };
    return { p: seen(0), v: mul(sub(seen(1), seen(-1)), 0.5) };
  }
  /** How the Moon itself moves around the Earth. */
  moonSpeed(t: number): Vector {
    return mul(sub(this.moon(t + 30), this.moon(t - 30)), 1 / 60);
  }
}

function triad(a: Vector, b: Vector): Frame {
  const x = unit(a);
  const z = unit(cross(a, b));
  return [x, cross(z, x), z];
}
const aroundZ = ([x, y, z]: Vector, a: number): Vector => [
  x * Math.cos(a) - y * Math.sin(a),
  x * Math.sin(a) + y * Math.cos(a),
  z,
];
const aroundY = ([x, y, z]: Vector, a: number): Vector => [
  x * Math.cos(a) + z * Math.sin(a),
  y,
  z * Math.cos(a) - x * Math.sin(a),
];
const mix = (a: number[], b: number[], s: number): Vector =>
  [0, 1, 2].map((k) => (a[k] ?? 0) + ((b[k] ?? 0) - (a[k] ?? 0)) * s) as Vector;

/** `a` and `b` hold a place and the speed there, `step` seconds apart. */
export function hermite(a: number[], b: number[], s: number, step: number): Vector {
  const from = (1 + 2 * s) * (1 - s) ** 2;
  const out = s * (1 - s) ** 2 * step;
  const to = s * s * (3 - 2 * s);
  const into = s * s * (s - 1) * step;
  return [0, 1, 2].map(
    (k) => from * (a[k] ?? 0) + out * (a[k + 3] ?? 0) + to * (b[k] ?? 0) + into * (b[k + 3] ?? 0),
  ) as Vector;
}
