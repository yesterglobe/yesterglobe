import { chance } from '../fire/houses.ts';
import type { Point } from '../fire/plane.ts';

/** Square metres of an ordinary piece of land with a house on it, and of what stays one garden. */
const USUAL = 330;
const LARGE = 1500;
/** Whoever was rich had a large one: about one piece in seven. */
const RICH = 0.14;
/** Square metres. Less is a leftover of the outline, and no house. */
const LEAST = 24;

/**
 * Divides the blocks of a town into pieces of land with one house each. The blocks are known, the
 * walls between the neighbours are not: they are drawn across the longer side, again and again,
 * until the pieces are as large as houses there usually were.
 */
export function divide(block: readonly Point[]): Point[][] {
  const size = area(block);
  if (size < LEAST) return [];
  const [x, y] = middle(block);
  const luck = chance(x, y, 3);
  const enough = luck < RICH ? LARGE : USUAL * (0.7 + 0.9 * chance(x, y, 5));
  if (size < enough * 1.4) return [[...block]];
  const [along, across] = directions(block);
  const reach = (d: Point) => {
    const all = block.map((p) => p[0] * d[0] + p[1] * d[1]);
    return [Math.min(...all), Math.max(...all)] as const;
  };
  const [a, b] = [reach(along), reach(across)];
  const [d, [from, to]] = a[1] - a[0] > b[1] - b[0] ? [along, a] : [across, b];
  const at = from + (to - from) * (0.42 + 0.16 * chance(x, y, 11));
  return [half(block, d, at), half(block, [-d[0], -d[1]], -at)].flatMap(divide);
}

/** What lies on one side of a straight line. */
function half(shape: readonly Point[], [dx, dy]: Point, limit: number): Point[] {
  const out: Point[] = [];
  const over = ([x, y]: Point) => x * dx + y * dy - limit;
  for (const [i, b] of shape.entries()) {
    const a = shape[i - 1] ?? shape.at(-1) ?? b;
    const [p, q] = [over(a), over(b)];
    if (p > 0 !== q > 0) {
      const t = p / (p - q);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
    if (q <= 0) out.push(b);
  }
  return out;
}

/** The direction of the longest side, because the houses stand along it, and the one across. */
function directions(shape: readonly Point[]): [Point, Point] {
  let best: Point = [1, 0];
  let most = 0;
  for (const [i, b] of shape.entries()) {
    const a = shape[i - 1] ?? shape.at(-1) ?? b;
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length > most) [most, best] = [length, [(b[0] - a[0]) / length, (b[1] - a[1]) / length]];
  }
  return [best, [-best[1], best[0]]];
}

export function area(shape: readonly Point[]): number {
  let sum = 0;
  for (const [i, b] of shape.entries()) {
    const a = shape[i - 1] ?? shape.at(-1) ?? b;
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(sum) / 2;
}

export function middle(shape: readonly Point[]): Point {
  const sum = shape.reduce((s, p) => [s[0] + p[0], s[1] + p[1]] as Point, [0, 0] as Point);
  return [sum[0] / shape.length, sum[1] / shape.length];
}
