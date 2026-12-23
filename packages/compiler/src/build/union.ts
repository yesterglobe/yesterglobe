import type { LonLat } from '@atlas/format';
import { type Polygon, pointInPolygon, pointInRing, type Ring, ringArea } from '../geo/rings.ts';

/** A polygon made of arcs, `~arc` where one runs backwards, as TopoJSON has it. */
export type ArcRings = number[][];

/**
 * The outline of several polygons that share their borders. An arc between two of them is
 * used twice and disappears, what remains is the edge. No new line is made, so the whole
 * costs next to nothing beside its parts.
 */
export function unite(
  parts: { rings: ArcRings; polygon: Polygon }[],
  arcs: readonly LonLat[][],
  inside: (polygon: Polygon) => LonLat,
): { rings: ArcRings; polygon: Polygon }[] {
  const edge = new Set<number>();
  for (const ref of parts.flatMap((p) => p.rings.flat())) {
    const arc = ref < 0 ? ~ref : ref;
    if (!edge.delete(arc)) edge.add(arc);
  }
  const outlines = close(edge, arcs)
    .map((refs) => ({ refs, ring: trace(refs, arcs) }))
    .filter(({ ring }) => ring.length >= 4)
    .sort((a, b) => Math.abs(ringArea(b.ring)) - Math.abs(ringArea(a.ring)));

  const whole: { rings: ArcRings; polygon: Polygon }[] = [];
  for (const { refs, ring } of outlines) {
    const middle = inside([ring]);
    const home = whole.findLast(({ polygon }) => pointInRing(middle, polygon[0] ?? []));
    if (parts.some(({ polygon }) => pointInPolygon(middle, polygon))) {
      // An area claimed twice has an edge of its own in the middle of the whole. That is no border.
      if (!home || !pointInPolygon(middle, home.polygon))
        whole.push({ rings: [refs], polygon: [ring] });
    } else if (home) {
      home.rings.push(refs);
      home.polygon.push(ring);
    }
  }
  return whole;
}

/** Joins arcs end to end. Starting at the lowest number, the same arcs always give the same rings. */
function close(edge: ReadonlySet<number>, arcs: readonly LonLat[][]): number[][] {
  const key = (p: LonLat | undefined) => `${p?.[0]},${p?.[1]}`;
  const open = new Set([...edge].sort((a, b) => a - b));
  const ends = new Map<string, number[]>();
  for (const arc of open) {
    for (const ref of [arc, ~arc]) {
      const start = key(startOf(ref, arcs));
      ends.set(start, [...(ends.get(start) ?? []), ref]);
    }
  }
  const rings: number[][] = [];
  for (const first of open) {
    open.delete(first);
    const ring = [first];
    const start = key(startOf(first, arcs));
    for (let at = key(startOf(~first, arcs)); at !== start; ) {
      const next = ends.get(at)?.find((ref) => open.has(ref < 0 ? ~ref : ref));
      if (next === undefined) break;
      open.delete(next < 0 ? ~next : next);
      ring.push(next);
      at = key(startOf(~next, arcs));
    }
    rings.push(ring);
  }
  return rings;
}

const startOf = (ref: number, arcs: readonly LonLat[][]) =>
  ref < 0 ? arcs[~ref]?.at(-1) : arcs[ref]?.[0];

function trace(refs: number[], arcs: readonly LonLat[][]): Ring {
  const ring: Ring = [];
  for (const ref of refs) {
    const line = arcs[ref < 0 ? ~ref : ref] ?? [];
    const points = ref < 0 ? [...line].reverse() : line;
    for (const p of ring.length === 0 ? points : points.slice(1)) ring.push(p);
  }
  return ring;
}
