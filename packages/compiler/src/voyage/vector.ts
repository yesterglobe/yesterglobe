/** Three numbers: a place in kilometres or a speed in kilometres per second. */
export type Vector = [number, number, number];
/** Three axes, each written in the coordinates of the sky. */
export type Frame = [Vector, Vector, Vector];

export const RAD = Math.PI / 180;
export const add = (a: Vector, b: Vector): Vector => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vector, b: Vector): Vector => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: Vector, k: number): Vector => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: Vector, b: Vector): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const length = (a: Vector): number => Math.sqrt(dot(a, a));
export const unit = (a: Vector): Vector => mul(a, 1 / length(a));
export const cross = (a: Vector, b: Vector): Vector => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

/** From a body into the sky. */
export const outward = (f: Frame, v: Vector): Vector =>
  add(add(mul(f[0], v[0]), mul(f[1], v[1])), mul(f[2], v[2]));
/** From the sky onto a body. */
export const inward = (f: Frame, v: Vector): Vector => [dot(f[0], v), dot(f[1], v), dot(f[2], v)];

/** Straight up at a place, in degrees. */
export const direction = (lon: number, lat: number): Vector => [
  Math.cos(lat * RAD) * Math.cos(lon * RAD),
  Math.cos(lat * RAD) * Math.sin(lon * RAD),
  Math.sin(lat * RAD),
];

/** Where east and north are for somebody who stands below `up`. */
export function compass(up: Vector, pole: Vector): { east: Vector; north: Vector } {
  const east = unit(cross(pole, up));
  return { east, north: cross(up, east) };
}
