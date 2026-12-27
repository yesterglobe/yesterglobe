import type { LonLat } from '@atlas/format';
import { topology } from 'topojson-server';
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
  const claims = (p: LonLat) => parts.filter(({ polygon }) => pointInPolygon(p, polygon)).length;
  // An area claimed twice has an edge of its own in the middle of the whole. That is no border.
  return outline(
    edge,
    arcs,
    (p) => claims(p) % 2 === 1,
    (p) => claims(p) > 0,
    inside,
  );
}

/**
 * What is left of a polygon without the land of others. It works where the same hand drew both,
 * so that no new line is made here either. Even so the two are not the same to the last bay, and
 * whatever is smaller than `sliver` is left out.
 */
export function without(
  polygon: Polygon,
  land: readonly Polygon[],
  sliver: number,
  inside: (polygon: Polygon) => LonLat,
): Polygon[] {
  const geometries = [polygon, ...land].map((coordinates) => ({
    type: 'Polygon' as const,
    coordinates,
  }));
  const all: GeoJSON.GeometryCollection = { type: 'GeometryCollection', geometries };
  const arcs = topology({ all }).arcs as LonLat[][];
  const rest = (p: LonLat) =>
    pointInPolygon(p, polygon) && !land.some((other) => pointInPolygon(p, other));
  const edge = closed(
    arcs.map((arc) => Math.abs(sideOf(arc, rest))),
    arcs,
  );
  return outline(edge, arcs, rest, rest, inside)
    .map((piece) => piece.polygon)
    .filter((piece) => Math.abs(ringArea(piece[0] ?? [])) > sliver);
}

/**
 * The lines that are most likely a border, so that no end of one stays loose. Where two pictures
 * of one coast cross each other, either both or none of them may look like the edge. Then the
 * least certain line decides otherwise.
 */
function closed(chances: number[], arcs: readonly LonLat[][]): Set<number> {
  const ends = arcs.map((arc) => [String(arc[0]), String(arc.at(-1))] as const);
  const edge = new Set<number>();
  const loose = new Set<string>();
  const flip = <T>(set: Set<T>, value: T) => set.delete(value) || set.add(value);
  const change = (arc: number) => {
    flip(edge, arc);
    for (const end of ends[arc] ?? []) flip(loose, end);
  };
  for (const [arc, chance] of chances.entries()) if (chance > 0.5) change(arc);
  const doubt = (arc: number) => Math.abs((chances[arc] ?? 0) - 0.5);
  for (const arc of [...arcs.keys()].sort((a, b) => doubt(a) - doubt(b))) {
    const [start, end] = ends[arc] ?? ['', ''];
    if (start !== end && loose.has(start) && loose.has(end)) change(arc);
  }
  return edge;
}

/** The areas within an edge, each with its holes. */
function outline(
  edge: ReadonlySet<number>,
  arcs: readonly LonLat[][],
  within: (p: LonLat) => boolean,
  solid: (p: LonLat) => boolean,
  inside: (polygon: Polygon) => LonLat,
): { rings: ArcRings; polygon: Polygon }[] {
  const outlines = close(edge, arcs, within)
    .map((refs) => ({ refs, ring: trace(refs, arcs) }))
    .filter(({ ring }) => ring.length >= 4)
    .sort((a, b) => Math.abs(ringArea(b.ring)) - Math.abs(ringArea(a.ring)));

  const whole: { rings: ArcRings; polygon: Polygon }[] = [];
  for (const { refs, ring } of outlines) {
    const middle = inside([ring]);
    const home = whole.findLast(({ polygon }) => pointInRing(middle, polygon[0] ?? []));
    if (solid(middle)) {
      if (!home || !pointInPolygon(middle, home.polygon))
        whole.push({ rings: [refs], polygon: [ring] });
    } else if (home) {
      home.rings.push(refs);
      home.polygon.push(ring);
    }
  }
  return whole;
}

/**
 * Joins arcs end to end. Starting at the lowest number, the same arcs always give the same rings.
 * Two areas can touch in a point, where four arcs meet. To stay with one of them, the way keeps
 * the area on its left and takes the first turn to that side.
 */
function close(
  edge: ReadonlySet<number>,
  arcs: readonly LonLat[][],
  within: (p: LonLat) => boolean,
): number[][] {
  const key = (p: LonLat | undefined) => `${p?.[0]},${p?.[1]}`;
  const open = new Set([...edge].sort((a, b) => a - b));
  const ends = new Map<string, number[]>();
  for (const arc of open) {
    for (const ref of [arc, ~arc]) {
      const start = key(pointsOf(ref, arcs)[0]);
      ends.set(start, [...(ends.get(start) ?? []), ref]);
    }
  }
  const rings: number[][] = [];
  for (const arc of open) {
    const first = sideOf(pointsOf(arc, arcs), within) > 0 ? arc : ~arc;
    const ring = [first];
    for (let last = first; ; ) {
      const from = pointsOf(~last, arcs);
      const ways = (ends.get(key(from[0])) ?? [])
        .filter((ref) => ref !== ~last && open.has(ref < 0 ? ~ref : ref))
        .map((ref) => ({ ref, turn: turn(from, pointsOf(ref, arcs)) }))
        .sort((a, b) => a.turn - b.turn);
      const next = ways[0]?.ref ?? first;
      if (last !== first) open.delete(last < 0 ? ~last : last);
      if (next === first) break;
      ring.push(next);
      last = next;
    }
    open.delete(arc);
    const back = ring.slice(1).reverse();
    rings.push(first === arc ? ring : [arc, ...back.map((ref) => ~ref)]);
  }
  return rings;
}

const pointsOf = (ref: number, arcs: readonly LonLat[][]): LonLat[] =>
  ref < 0 ? [...(arcs[~ref] ?? [])].reverse() : (arcs[ref] ?? []);

/**
 * On which side of a line an area lies: 1 on the left, -1 on the right, 0 on both or none. Where
 * two pictures of a coast part for a moment, one piece of the line tells nothing. So several vote.
 */
function sideOf(line: LonLat[], within: (p: LonLat) => boolean): number {
  const step = Math.ceil((line.length - 1) / 9);
  let [votes, pieces] = [0, 0];
  for (let i = 1; i < line.length; i += step) {
    const [a, b] = [line[i - 1] as LonLat, line[i] as LonLat];
    const [x, y] = [b[0] - a[0], b[1] - a[1]];
    const near = 0.01 / (Math.hypot(x, y) || 1);
    const beside = (by: number): LonLat => [(a[0] + b[0]) / 2 - y * by, (a[1] + b[1]) / 2 + x * by];
    votes += Number(within(beside(near))) - Number(within(beside(-near)));
    pieces++;
  }
  return votes / pieces;
}

/** How far to turn clockwise from the way back to the way on. */
function turn(back: LonLat[], on: LonLat[]): number {
  const angle = ([a = [0, 0], b = a]: LonLat[]) => Math.atan2(b[1] - a[1], b[0] - a[0]);
  const by = angle(back) - angle(on);
  return by > 0 ? by : by + 2 * Math.PI;
}

function trace(refs: number[], arcs: readonly LonLat[][]): Ring {
  const ring: Ring = [];
  for (const ref of refs) {
    const line = arcs[ref < 0 ? ~ref : ref] ?? [];
    const points = ref < 0 ? [...line].reverse() : line;
    for (const p of ring.length === 0 ? points : points.slice(1)) ring.push(p);
  }
  return ring;
}
