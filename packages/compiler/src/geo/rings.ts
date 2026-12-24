import type { LonLat } from '@atlas/format';

export type Ring = LonLat[];
export type Polygon = Ring[];

export const samePoint = (a: LonLat | undefined, b: LonLat | undefined) =>
  a !== undefined && b !== undefined && a[0] === b[0] && a[1] === b[1];

/** Joins lines end to end into closed rings and counts those that do not close. */
export function assembleRings(lines: readonly LonLat[][]): { rings: Ring[]; open: number } {
  const key = (p: LonLat) => `${p[0]},${p[1]}`;
  const pending = new Set(lines.filter((line) => line.length > 1).map((line) => ({ line })));
  const ends = new Map<string, Set<{ line: LonLat[] }>>();
  const link = (item: { line: LonLat[] }, action: 'add' | 'delete') => {
    for (const p of [item.line[0], item.line.at(-1)] as LonLat[]) {
      const k = key(p);
      if (!ends.has(k)) ends.set(k, new Set());
      ends.get(k)?.[action](item);
    }
  };
  for (const item of pending) link(item, 'add');

  const rings: Ring[] = [];
  let open = 0;
  for (const seed of pending) {
    pending.delete(seed);
    link(seed, 'delete');
    const ring = [...seed.line];
    while (!samePoint(ring[0], ring.at(-1))) {
      const next = [...(ends.get(key(ring.at(-1) as LonLat)) ?? [])][0];
      if (!next) break;
      pending.delete(next);
      link(next, 'delete');
      const line = samePoint(next.line[0], ring.at(-1)) ? next.line : [...next.line].reverse();
      for (const p of line.slice(1)) ring.push(p);
    }
    if (!samePoint(ring[0], ring.at(-1))) open++;
    // Closed but collapsed by simplification: an enclave smaller than the tolerance.
    else if (ring.length >= 4) rings.push(ring);
  }
  return { rings, open };
}

export function ringArea(ring: Ring): number {
  let sum = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const a = ring[i] as LonLat;
    const b = ring[i + 1] as LonLat;
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return sum / 2;
}

export function pointInRing(p: LonLat, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i] as LonLat;
    const b = ring[j] as LonLat;
    if (
      a[1] > p[1] !== b[1] > p[1] &&
      p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]
    ) {
      inside = !inside;
    }
  }
  return inside;
}

export const pointInPolygon = (p: LonLat, polygon: Polygon) =>
  pointInRing(p, polygon[0] ?? []) && !polygon.slice(1).some((hole) => pointInRing(p, hole));

/** The same for many points of a grid: what a polygon looks like at one latitude is worked out only once. */
export function insideOf(polygon: Polygon): (p: LonLat) => boolean {
  const crossings = new Map<number, number[]>();
  const at = (y: number) =>
    polygon.flatMap((ring) =>
      ring.flatMap((b, i): number[] => {
        const a = ring[i === 0 ? ring.length - 1 : i - 1] ?? b;
        if (b[1] > y === a[1] > y) return [];
        return [((a[0] - b[0]) * (y - b[1])) / (a[1] - b[1]) + b[0]];
      }),
    );
  return ([x, y]) => {
    const line = crossings.get(y) ?? at(y);
    crossings.set(y, line);
    return line.filter((crossing) => x < crossing).length % 2 === 1;
  };
}

/** Groups holes with the smallest outer ring that contains them. */
export function toPolygons(outer: Ring[], inner: Ring[]): Polygon[] {
  const polygons: Polygon[] = outer.map((ring) => [ring]);
  const byArea = [...polygons].sort(
    (a, b) => Math.abs(ringArea(a[0] ?? [])) - Math.abs(ringArea(b[0] ?? [])),
  );
  for (const hole of inner) {
    // A hole may touch the outline, and a point on a line is neither inside nor outside. Then the next one tells.
    for (const point of hole) {
      const home = byArea.find((polygon) => pointInRing(point, polygon[0] ?? []));
      home?.push(hole);
      if (home) break;
    }
  }
  return polygons;
}

/** A grid of points inside a polygon, or its first corner if it is too thin for any. */
export function pointsIn(polygon: Polygon): LonLat[] {
  const [west, south, east, north] = bounds(polygon[0] ?? []);
  const steps = 14;
  const inside: LonLat[] = [];
  for (let i = 0; i < steps; i++) {
    for (let j = 0; j < steps; j++) {
      const p: LonLat = [
        west + ((i + 0.5) / steps) * (east - west),
        south + ((j + 0.5) / steps) * (north - south),
      ];
      if (pointInPolygon(p, polygon)) inside.push(p);
    }
  }
  return inside.length > 0 ? inside : [polygon[0]?.[0] ?? [0, 0]];
}

export function bounds(ring: Ring): Box {
  let box: Box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of ring)
    box = [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)];
  return box;
}
export type Box = [number, number, number, number];

export const overlap = (a: Box, b: Box) =>
  a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];

/** The rings of a polygon that is written down as references to shared lines. */
export const ringsOf = (rings: number[][], arcs: LonLat[][]): Polygon =>
  rings.map((refs) =>
    refs.flatMap((ref, i) => {
      const line = arcs[ref < 0 ? ~ref : ref] ?? [];
      return (ref < 0 ? [...line].reverse() : line).slice(i === 0 ? 0 : 1);
    }),
  );
