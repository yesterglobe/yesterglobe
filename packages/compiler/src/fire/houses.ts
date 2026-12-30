import { isIn, type Point } from './plane.ts';

export interface House {
  at: Point;
  /** Where its front looks, in degrees. 0 is north. */
  facing: number;
  /** Metres along the street and away from it. */
  width: number;
  depth: number;
}
/** Ground on which no house can stand, because something else does. */
export interface Plot {
  at: Point;
  facing: number;
  length: number;
  width: number;
}

/** Metres. The usual front of a house in a dense old town, and how far it reached back. */
const FRONT = 5.2;
const DEPTH = 9.4;
/** Metres between the rows of a block: yards and narrow alleys. */
const YARD = 2.6;
const ROWS = 9;
/** Outside of the crowded middle of the city. */
const WIDER = 1.25;

type Box = [x: number, y: number, ux: number, uy: number, halfU: number, halfV: number];

/**
 * Puts as many houses into the blocks as were counted. Where each of them stood is not known: they
 * stand along the streets and behind each other in rows, as closely as their number asks for.
 */
export function settle(blocks: readonly Point[][][], count: number, taken: readonly Plot[]) {
  const plots = taken.map(boxOf);
  const build = (scale: number) =>
    blocks.flatMap((block, i) => rowsIn(block, scale, plots, i)).sort((a, b) => a.row - b.row);
  // Fronts that are half as wide leave room for about twice as many.
  let scale = 1;
  let houses = build(scale);
  for (let i = 0; i < 12 && (houses.length < count || houses.length > count * 1.01); i++) {
    scale *= (houses.length / (count * 1.004)) ** 0.8;
    houses = build(scale);
  }
  if (houses.length < count) throw new Error(`there is no room for ${count} houses`);
  // Whoever is too many lived in the last yard.
  return houses.slice(0, count).map(({ row: _, ...house }): House => house);
}

/** One row of houses around each block, for quarters where nobody counted them. */
export function outline(blocks: readonly Point[][][], taken: readonly Plot[]): House[] {
  const plots = taken.map(boxOf);
  return blocks.flatMap((block, i) =>
    rowsIn(block, WIDER, plots, i, 1).map(({ row: _, ...house }): House => house),
  );
}

function rowsIn(
  block: readonly Point[][],
  scale: number,
  plots: readonly Box[],
  seed: number,
  rows = ROWS,
) {
  const depth = DEPTH * Math.sqrt(scale);
  const houses: (House & { row: number })[] = [];
  const near = plots.filter((plot) => {
    const reach = plot[4] + plot[5] + 5;
    return (block[0] ?? []).some(([x, y]) => Math.hypot(x - plot[0], y - plot[1]) < reach + 90);
  });
  const boxes = [...near];
  for (let row = 0; row < rows; row++) {
    const before = houses.length;
    const back = row * (depth + YARD) + depth / 2 + 0.3;
    for (const ring of block) {
      for (const [i, b] of ring.entries()) {
        const a = ring[i - 1];
        if (!a) continue;
        const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (length < 2.5) continue;
        const [ux, uy] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
        // Outlines and holes may run either way, so try on which side the block is.
        const middle: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const left = isIn(block, [middle[0] - uy * 0.8, middle[1] + ux * 0.8]);
        const [nx, ny] = left ? [-uy, ux] : [uy, -ux];
        for (let s = 0.2; s < length; ) {
          const luck = chance(a[0] + ux * s, a[1] + uy * s, seed + row);
          const front = FRONT * scale * (0.78 + 0.44 * luck);
          const along = s + front / 2;
          if (along + front * 0.3 > length) break;
          const at: Point = [a[0] + ux * along + nx * back, a[1] + uy * along + ny * back];
          const box: Box = [...at, ux, uy, front / 2, depth / 2];
          if (!fits(block, box) || boxes.some((other) => touch(box, other))) {
            s += 1.4;
            continue;
          }
          boxes.push(box);
          houses.push({
            at,
            facing: ((Math.atan2(-nx, ny) * 180) / Math.PI + 360) % 360,
            width: front,
            depth,
            row,
          });
          s += front;
        }
      }
    }
    if (houses.length === before) break;
  }
  return houses;
}

function boxOf({ at, facing, length, width }: Plot): Box {
  const angle = (facing * Math.PI) / 180;
  return [...at, Math.sin(angle), -Math.cos(angle), length / 2, width / 2];
}

/** A tenth of a house may stick out, because outlines are never as exact as a wall. */
function fits(block: readonly Point[][], [x, y, ux, uy, u, v]: Box): boolean {
  const [a, b] = [u * 0.8, v * 0.8];
  return (
    [
      [a, b],
      [a, -b],
      [-a, b],
      [-a, -b],
    ] as const
  ).every(([s, t]) => isIn(block, [x + ux * s - uy * t, y + uy * s + ux * t]));
}

/** Whether two boxes stand on the same ground: only if no line can be drawn between them. */
function touch(a: Box, b: Box): boolean {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  if (Math.hypot(dx, dy) > Math.hypot(a[4], a[5]) + Math.hypot(b[4], b[5])) return false;
  const apart = (x: number, y: number) => {
    const reach = ([, , ux, uy, u, v]: Box) =>
      (Math.abs(ux * x + uy * y) * u + Math.abs(ux * y - uy * x) * v) * 0.9;
    return Math.abs(dx * x + dy * y) >= reach(a) + reach(b);
  };
  return !(apart(a[2], a[3]) || apart(-a[3], a[2]) || apart(b[2], b[3]) || apart(-b[3], b[2]));
}

/** A number from 0 to 1 that is always the same at the same place. */
export function chance(x: number, y: number, k: number): number {
  const s = Math.sin(x * 12.9898 + y * 78.233 + k * 37.719) * 43758.5453;
  return s - Math.floor(s);
}
