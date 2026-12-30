import { fromMercator } from './gl.ts';

/** Mercator x and y, and square kilometres. */
export type Isle = readonly [x: number, y: number, area: number];

export interface Archipelago {
  at: [x: number, y: number];
  /** How wide a name may stand over it, in kilometres. */
  width: number;
  /** So close together that a name on them would hide them. It stands under their coast. */
  alone: boolean;
}

/** The longest way across the sea between islands that count as one group, in kilometres. */
const REACH = 500;
/** Even the smallest island has room for a name beside it, there is only water. */
const NARROWEST = 260;
const EQUATOR = 40_075;

/**
 * Who sees a map of the Pacific sees water. A state there is as wide as the way between its islands, not as the
 * largest of them. Kiribati is three groups, each a thousand kilometres and more from the next.
 */
export function archipelagos(isles: readonly Isle[]): Archipelago[] {
  const rest = isles.map(([x, y, area]) => ({ x, y, area }));
  const groups: (typeof rest)[] = [];
  for (let first = rest.pop(); first; first = rest.pop()) {
    const group = [first];
    for (const from of group)
      for (let i = rest.length - 1; i >= 0; i--) {
        const to = rest[i];
        if (!to) continue;
        // The 180th meridian runs through Fiji.
        const x = to.x + Math.round(from.x - to.x);
        const narrow = Math.cos((fromMercator(from.x, from.y)[1] * Math.PI) / 180);
        if (Math.hypot(x - from.x, to.y - from.y) * EQUATOR * narrow > REACH) continue;
        group.push({ ...to, x });
        rest.splice(i, 1);
      }
    groups.push(group);
  }
  return groups
    .map((group) => {
      const [xs, ys] = [group.map((g) => g.x), group.map((g) => g.y)];
      const [west, east] = [Math.min(...xs), Math.max(...xs)];
      const [north, south] = [Math.min(...ys), Math.max(...ys)];
      const middle: [number, number] = [(west + east) / 2, (north + south) / 2];
      const narrow = Math.cos((fromMercator(...middle)[1] * Math.PI) / 180);
      const across = Math.hypot(east - west, south - north) * EQUATOR * narrow;
      const land = Math.sqrt(group.reduce((sum, g) => sum + g.area, 0));
      const alone = across < 200;
      // The coast in the south, as if every island were round.
      const shores = group.map((g) => g.y + Math.sqrt(g.area / Math.PI) / (EQUATOR * narrow));
      const y = alone ? Math.max(...shores) : middle[1];
      return {
        at: [middle[0] - Math.floor(middle[0]), y] as [number, number],
        width: Math.max(NARROWEST, land, across * 0.7),
        alone,
      };
    })
    .sort((a, b) => b.width - a.width);
}
