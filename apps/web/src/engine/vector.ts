/** A place, or a direction. */
export type Vec = [number, number, number];
/** Three axes, one after the other. */
export type Axes = [Vec, Vec, Vec];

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
/** From 0 to 1 with a gentle start and end, and level outside. */
export const smooth = (x: number): number => {
  const s = Math.max(0, Math.min(1, x));
  return s * s * (3 - 2 * s);
};
