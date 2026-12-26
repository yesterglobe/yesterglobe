import type { LonLat, Way } from '@atlas/format';

export interface Street {
  line: LonLat[];
  /** Metres. */
  width: number;
}

type Point = [number, number];
interface Edge {
  a: number;
  b: number;
  length: number;
  width: number;
}

/** Metres that a street may end before the next one and still lead into it. */
const GAP = 4;

/**
 * How far it is from every street to the nearest well for somebody who walks. Streets that cross
 * are connected, and where two wells are equally far a street is cut, so that along each piece
 * the way only gets longer.
 */
export function waysToWells(streets: readonly Street[], wells: readonly LonLat[]): Way[] {
  const plane = planeAround(streets[0]?.line[0] ?? [0, 0]);
  const lines = streets.map(({ line, width }) => ({ points: line.map(plane.to), width }));
  const cuts = lines.map(({ points }) => points.slice(1).map((): Point[] => []));
  const links: { from: Point; to: Point; width: number }[] = [];

  for (const [i, one] of lines.entries()) {
    for (const [j, other] of lines.entries()) {
      if (i < j)
        each(one.points, (a, b, k) =>
          each(other.points, (c, d, l) => {
            const p = crossing(a, b, c, d);
            if (!p) return;
            cuts[i]?.[k]?.push(p);
            cuts[j]?.[l]?.push(p);
          }),
        );
      if (i === j) continue;
      // A side street often ends at the edge of the street it leads into.
      for (const end of [one.points[0], one.points.at(-1)]) {
        const door = end && nearestOn(other.points, end);
        if (!door || door.distance > (one.width + other.width) / 2 + GAP) continue;
        cuts[j]?.[door.segment]?.push(door.at);
        links.push({ from: end, to: door.at, width: Math.min(one.width, other.width) });
      }
    }
  }
  const starts = wells.map((at) => {
    const p = plane.to(at);
    const doors = lines.map(({ points }, line) => ({ line, ...nearestOn(points, p) }));
    const door = doors.reduce((best, next) => (next.distance < best.distance ? next : best));
    cuts[door.line]?.[door.segment]?.push(door.at);
    return door;
  });

  const nodes: Point[] = [];
  const known = new Map<string, number>();
  const node = (p: Point) => {
    const key = `${p[0].toFixed(2)} ${p[1].toFixed(2)}`;
    let id = known.get(key);
    if (id === undefined) {
      id = nodes.push(p) - 1;
      known.set(key, id);
    }
    return id;
  };
  const edges: Edge[] = [];
  const connect = (p: Point, q: Point, width: number) => {
    const [a, b] = [node(p), node(q)];
    if (a !== b) edges.push({ a, b, length: Math.hypot(q[0] - p[0], q[1] - p[1]), width });
  };
  for (const [i, { points, width }] of lines.entries())
    each(points, (a, b, k) => {
      const along = (p: Point) => (p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1]);
      const row = [a, ...(cuts[i]?.[k] ?? []).sort((p, q) => along(p) - along(q)), b];
      for (const [n, q] of row.entries()) {
        const p = row[n - 1];
        if (p) connect(p, q, width);
      }
    });
  for (const { from, to, width } of links) connect(from, to, width);

  const reached = walk(
    nodes.length,
    edges,
    starts.map(({ at, distance }) => [node(at), distance]),
  );
  return edges.flatMap(({ a, b, length, width }) => {
    const [from, to] = [reached[a], reached[b]];
    const [p, q] = [nodes[a], nodes[b]];
    // Nobody gets to a street that leads nowhere.
    if (!from || !to || !p || !q) return [];
    const way = (start: Point, end: Point, metres: [number, number], well: number): Way => ({
      from: plane.back(start),
      to: plane.back(end),
      width,
      metres: [round(metres[0]), round(metres[1])],
      well,
    });
    const meet = (to.metres - from.metres + length) / 2;
    if (meet >= length - 0.05) return [way(p, q, [from.metres, from.metres + length], from.well)];
    if (meet <= 0.05) return [way(q, p, [to.metres, to.metres + length], to.well)];
    const t = meet / length;
    const middle: Point = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
    const far = from.metres + meet;
    return [
      way(p, middle, [from.metres, far], from.well),
      way(q, middle, [to.metres, far], to.well),
    ];
  });
}

const round = (metres: number) => Math.round(metres * 10) / 10;

/** The shortest way to each node, by Dijkstra. A quarter has a few hundred, so no heap. */
function walk(size: number, edges: readonly Edge[], starts: [node: number, metres: number][]) {
  const reached = new Array<{ metres: number; well: number } | undefined>(size);
  const open = new Set<number>();
  const next = Array.from({ length: size }, (): { to: number; length: number }[] => []);
  for (const { a, b, length } of edges) {
    next[a]?.push({ to: b, length });
    next[b]?.push({ to: a, length });
  }
  const reach = (id: number, metres: number, well: number) => {
    if (metres >= (reached[id]?.metres ?? Number.POSITIVE_INFINITY)) return;
    reached[id] = { metres, well };
    open.add(id);
  };
  for (const [well, [id, metres]] of starts.entries()) reach(id, metres, well);
  while (open.size > 0) {
    let nearest = -1;
    let least = Number.POSITIVE_INFINITY;
    for (const id of open) {
      const metres = reached[id]?.metres ?? least;
      if (metres < least) [nearest, least] = [id, metres];
    }
    open.delete(nearest);
    const here = reached[nearest];
    if (!here) break;
    for (const { to, length } of next[nearest] ?? []) reach(to, here.metres + length, here.well);
  }
  return reached;
}

/** A quarter is small enough to be flat. */
function planeAround([lon, lat]: LonLat) {
  const north = 111_250;
  const east = 111_320 * Math.cos((lat * Math.PI) / 180);
  return {
    to: ([x, y]: LonLat): Point => [(x - lon) * east, (y - lat) * north],
    back: ([x, y]: Point): LonLat => [
      Number((lon + x / east).toFixed(6)),
      Number((lat + y / north).toFixed(6)),
    ],
  };
}

function each(points: readonly Point[], visit: (a: Point, b: Point, i: number) => void): void {
  for (const [i, b] of points.entries()) {
    const a = points[i - 1];
    if (a) visit(a, b, i - 1);
  }
}

function crossing(a: Point, b: Point, c: Point, d: Point): Point | null {
  const [rx, ry] = [b[0] - a[0], b[1] - a[1]];
  const [sx, sy] = [d[0] - c[0], d[1] - c[1]];
  const area = rx * sy - ry * sx;
  if (Math.abs(area) < 1e-9) return null;
  const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / area;
  const u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / area;
  return t < 0 || t > 1 || u < 0 || u > 1 ? null : [a[0] + rx * t, a[1] + ry * t];
}

function nearestOn(points: readonly Point[], p: Point) {
  let best = { at: p, segment: 0, distance: Number.POSITIVE_INFINITY };
  each(points, (a, b, segment) => {
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const square = dx * dx + dy * dy;
    const along = square ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / square : 0;
    const t = Math.max(0, Math.min(1, along));
    const at: Point = [a[0] + dx * t, a[1] + dy * t];
    const distance = Math.hypot(p[0] - at[0], p[1] - at[1]);
    if (distance < best.distance) best = { at, segment, distance };
  });
  return best;
}
