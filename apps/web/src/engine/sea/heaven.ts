import type { Instant } from '@atlas/chronology';
import type { Axes, Vec } from '../vector.ts';

const RAD = Math.PI / 180;

/** Degrees that the sky has turned over a place, for a moment in days since 1970. */
const sidereal = (t: Instant, lon: number) => {
  const turned = 280.46062 + 360.98564737 * (t - 10957.5) + lon;
  return (((turned % 360) + 360) % 360) * RAD;
};

/**
 * The axes of the starry sky over a place, seen as east, north and up: towards the first point of
 * Aries, a quarter further east on the equator, and the pole.
 */
export function heaven(t: Instant, lon: number, lat: number): Axes {
  const [s, p] = [sidereal(t, lon), lat * RAD];
  return [
    [-Math.sin(s), -Math.sin(p) * Math.cos(s), Math.cos(p) * Math.cos(s)],
    [Math.cos(s), -Math.sin(p) * Math.sin(s), Math.cos(p) * Math.sin(s)],
    [0, Math.cos(p), Math.sin(p)],
  ];
}

/** A star as a direction in that sky. Both are degrees. */
export function starAt(ascension: number, declination: number): Vec {
  const [a, d] = [ascension * RAD, declination * RAD];
  return [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)];
}

/** The way to the Sun, east, north and up. The same formulas as in sun.ts. */
export function towardsSun(t: Instant, lon: number, lat: number): Vec {
  const n = t - 10957.5;
  const turn = (x: number) => (((x % 360) + 360) % 360) * RAD;
  const anomaly = turn(357.528 + 0.9856003 * n);
  const ecliptic =
    turn(280.46 + 0.9856474 * n) + (1.915 * Math.sin(anomaly) + 0.02 * Math.sin(2 * anomaly)) * RAD;
  const tilt = (23.439 - 0.0000004 * n) * RAD;
  const [x, y, z] = [
    Math.cos(ecliptic),
    Math.cos(tilt) * Math.sin(ecliptic),
    Math.sin(tilt) * Math.sin(ecliptic),
  ];
  const axes = heaven(t, lon, lat);
  return [0, 1, 2].map(
    (i) => (axes[0][i] ?? 0) * x + (axes[1][i] ?? 0) * y + (axes[2][i] ?? 0) * z,
  ) as Vec;
}
