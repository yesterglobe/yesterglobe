import type { LonLat } from '@atlas/format';
import { type Polygon, type Ring, ringArea, samePoint, toPolygons } from './rings.ts';

/** A part of a ring between two crossings of the cut. */
interface Chain {
  points: LonLat[];
  from: number;
  to: number;
}

interface Crossing {
  /** Where on the cut. */
  along: number;
  /** The inside of the polygon begins here and does not end here. */
  opens: boolean;
}

/**
 * Cuts a polygon in two, along a meridian (axis 0) or a parallel (axis 1). Both sides get the same points on the
 * cut, so no gap opens between them.
 */
export function cutPolygon(polygon: Polygon, axis: 0 | 1, at: number): [Polygon[], Polygon[]] {
  const whole: [Ring[], Ring[]][] = [
    [[], []],
    [[], []],
  ];
  const chains: [Chain[], Chain[]] = [[], []];
  const crossings: Crossing[] = [];
  // A point on the cut counts as behind it. That way every ring crosses an even number of times.
  const side = (p: LonLat) => (p[axis] < at ? 0 : 1);

  polygon.forEach((ring, index) => {
    const points = ring.slice(0, -1);
    const next = (i: number) => points[(i + 1) % points.length] as LonLat;
    const start = points.findIndex((p, i) => side(p) !== side(next(i)));
    if (start < 0) {
      whole[side(points[0] as LonLat)]?.[index === 0 ? 0 : 1].push(ring);
      return;
    }
    // Holes run the other way round than the outline, whichever way that is in the source.
    const insideLeft = ringArea(ring) > 0 === (index === 0);
    const first = crossings.length;
    let chain: Chain | undefined;
    for (let step = 0; step < points.length; step++) {
      const i = (start + step) % points.length;
      const a = points[i] as LonLat;
      const b = next(i);
      if (chain) chain.points.push(a);
      if (side(a) === side(b)) continue;
      const other = axis === 0 ? 1 : 0;
      const share = (at - a[axis]) / (b[axis] - a[axis]);
      const along = round(a[other] + share * (b[other] - a[other]));
      const point: LonLat = axis === 0 ? [at, along] : [along, at];
      const opens = ((side(b) === 1) === (axis === 0)) === insideLeft;
      const id = crossings.push({ along, opens }) - 1;
      if (chain) {
        chain.points.push(point);
        chain.to = id;
      }
      chain = { points: [point], from: id, to: first };
      chains[side(b)].push(chain);
    }
    // The walk began just before the first crossing, so the last part ends there.
    const opening = chains[side(next(start))].find((c) => c.from === first);
    chain?.points.push(points[start] as LonLat, opening?.points[0] as LonLat);
  });

  const partner = pairs(crossings);
  return [0, 1].map((half) => {
    const [outer = [], holes = []] = whole[half] ?? [];
    return toPolygons([...join(chains[half as 0 | 1], partner), ...outer], holes);
  }) as [Polygon[], Polygon[]];
}

/** Along the cut, the inside lies between the first and the second crossing, the third and the fourth. */
function pairs(crossings: readonly Crossing[]): number[] {
  const order = crossings.map((crossing, id) => ({ ...crossing, id }));
  order.sort((a, b) => a.along - b.along);
  const partner: number[] = [];
  order.forEach((here, i) => {
    // An island that only touches the cut crosses it twice in one place. The order there decides whether it stays.
    const wanted = i % 2 === 0;
    const swap = order.findIndex((c, k) => k > i && c.along === here.along && c.opens === wanted);
    if (here.opens !== wanted && swap > 0) {
      order[i] = order[swap] as typeof here;
      order[swap] = here;
    }
    if (wanted) return;
    const [a, b] = [order[i - 1] as typeof here, order[i] as typeof here];
    partner[a.id] = b.id;
    partner[b.id] = a.id;
  });
  return partner;
}

function join(chains: readonly Chain[], partner: readonly number[]): Ring[] {
  const at = new Map(chains.flatMap((c) => [[c.from, c] as const, [c.to, c] as const]));
  const pending = new Set(chains);
  const rings: Ring[] = [];
  for (const seed of chains) {
    if (!pending.delete(seed)) continue;
    const ring = [...seed.points];
    let end = partner[seed.to] as number;
    while (end !== seed.from) {
      const chain = at.get(end);
      if (!chain || !pending.delete(chain)) break;
      const forward = chain.from === end;
      for (const p of forward ? chain.points : [...chain.points].reverse()) ring.push(p);
      end = partner[forward ? chain.to : chain.from] as number;
    }
    ring.push(ring[0] as LonLat);
    const clean = ring.filter((p, i) => i === 0 || !samePoint(p, ring[i - 1]));
    if (clean.length >= 4 && ringArea(clean) !== 0) rings.push(clean);
  }
  return rings;
}

const round = (value: number) => Math.round(value * 1e5) / 1e5;

/** The parallel at a height of the square map that tiles are cut from, 0 in the north and 1 in the south. */
const parallel = (y: number) =>
  round((Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI);

/**
 * Cuts a polygon into pieces of at most `most` points, along the edges of map tiles. Large pieces remain where
 * there is nothing to see.
 */
export function splitPolygon(polygon: Polygon, most: number, z = 0, x = 0, y = 0): Polygon[] {
  const points = polygon.reduce((sum, ring) => sum + ring.length, 0);
  if (points <= most || z === 12) return [polygon];
  const cells = 2 ** (z + 1);
  const meridian = ((2 * x + 1) / cells) * 360 - 180;
  return cutPolygon(polygon, 0, meridian).flatMap((half, east) =>
    half.flatMap((part) =>
      cutPolygon(part, 1, parallel((2 * y + 1) / cells)).flatMap((quarter, north) =>
        quarter.flatMap((piece) =>
          splitPolygon(piece, most, z + 1, 2 * x + east, 2 * y + 1 - north),
        ),
      ),
    ),
  );
}
