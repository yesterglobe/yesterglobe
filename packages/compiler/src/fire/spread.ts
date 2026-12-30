import { isIn, type Point } from './plane.ts';

/** Metres. A house and a half, finer than anybody could know. */
const STEP = 12;
/** Metres around a dated place that burned together with it. */
const NEAR = 16;
/** Pushes each round further than it asks for, which gets there in a tenth of the rounds. */
const PUSH = 1.92;
const ROUNDS = 6000;
/** Minutes. */
const DONE = 0.02;

export interface Field {
  west: number;
  north: number;
  step: number;
  columns: number;
  minutes: number[];
}

/**
 * When the fire came to each piece of ground between the places whose time is known. Every piece
 * takes the average of those around it. So the fire never jumps by itself: ground without a source
 * always burns later than some of its neighbours, and only a dated place can be a new beginning.
 */
export function spread(
  burnt: readonly (readonly Point[])[],
  places: readonly { at: Point; minute: number }[],
): Field {
  const all = burnt.flat();
  const least = (axis: 0 | 1) => all.reduce((a, p) => Math.min(a, p[axis]), Infinity) - STEP;
  const most = (axis: 0 | 1) => all.reduce((a, p) => Math.max(a, p[axis]), -Infinity) + STEP;
  const [west, north] = [Math.floor(least(0)), Math.floor(least(1))];
  const columns = Math.ceil((most(0) - west) / STEP);
  const rows = Math.ceil((most(1) - north) / STEP);
  const at = (i: number): Point => [
    west + ((i % columns) + 0.5) * STEP,
    north + (Math.floor(i / columns) + 0.5) * STEP,
  ];
  const cells = Array.from({ length: columns * rows }, (_, i) => i).filter((i) =>
    isIn(burnt, at(i)),
  );
  const inside = new Set(cells);
  const value = new Float64Array(columns * rows).fill(-1);
  const known = new Set<number>();
  const away = (i: number, p: Point) => {
    const [x, y] = at(i);
    return Math.hypot(x - p[0], y - p[1]);
  };
  // Where two places are close to each other, the ground belongs to the nearer one.
  for (const i of cells) {
    let nearest = Infinity;
    for (const place of places) {
      const d = away(i, place.at);
      if (d >= nearest) continue;
      nearest = d;
      value[i] = place.minute;
    }
    if (nearest <= NEAR) known.add(i);
  }
  // A place at the edge may have no middle of a square nearby, but it has a nearest one.
  for (const { at: p, minute } of places) {
    const i = cells.reduce((a, b) => (away(b, p) < away(a, p) ? b : a), cells[0] ?? 0);
    if (known.has(i)) continue;
    known.add(i);
    value[i] = minute;
  }

  const open = cells
    .filter((i) => !known.has(i))
    .map((i) => ({
      i,
      around: [i - 1, i + 1, i - columns, i + columns].filter((j) => inside.has(j)),
    }))
    .filter(({ around }) => around.length > 0);
  for (let round = 0; round < ROUNDS; round++) {
    let change = 0;
    for (const { i, around } of open) {
      let sum = 0;
      for (const j of around) sum += value[j] ?? 0;
      const step = sum / around.length - (value[i] ?? 0);
      value[i] = (value[i] ?? 0) + step * PUSH;
      change = Math.max(change, Math.abs(step));
    }
    if (change < DONE) break;
  }
  return { west, north, step: STEP, columns, minutes: Array.from(value, (v) => Math.round(v)) };
}

/** The minute at a point, or of the nearest ground that burned. */
export function minuteAt({ west, north, step, columns, minutes }: Field, [x, y]: Point): number {
  const rows = minutes.length / columns;
  const [cx, cy] = [(x - west) / step, (y - north) / step];
  let best = -1;
  let least = Infinity;
  for (let r = Math.max(0, Math.floor(cy) - 3); r <= Math.min(rows - 1, cy + 3); r++)
    for (let c = Math.max(0, Math.floor(cx) - 3); c <= Math.min(columns - 1, cx + 3); c++) {
      const minute = minutes[r * columns + c] ?? -1;
      const d = Math.hypot(c + 0.5 - cx, r + 0.5 - cy);
      if (minute >= 0 && d < least) [least, best] = [d, minute];
    }
  return best;
}
