import { type Instant, parseDate, parseSpan } from '@atlas/chronology';
import { type AtlasRecord, encodePack, type FrontMeta, type LonLat } from '@atlas/format';
import { distanceKm } from '../check.ts';
import type { TerritoryRow } from './territories.ts';

/** The raster has at least this many columns, and more where a cell would get larger than `CELL`, in km. */
const LEAST = 384;
const CELL = 3.9;
export const NEVER = 65535;
/** Half the width of the strip in which the front creeps while it stands still, in km. */
const RAMP = 3;
/** How far a town keeps the line on which the front rests away from itself, in km. */
const BANK = 5;
/** How far behind that line the wait is no longer felt, in km. */
const FADE = 100;
/** How far off the line one looks to see from which side the front came, in km. */
const JUDGE = 22;
/** How much contradicting neighbours may give way, in km. On an island it has to be less. */
const SLACK = 1.5;
const SLACK_PER_KM = 1 / 260;
/** At best one unit of the stored field is a thousandth of a day, about a minute and a half. */
const FINEST = 1000;

interface Point {
  x: number;
  y: number;
}

interface Sample extends Point {
  t: number;
}

/**
 * Computes a front from dated places.
 *
 * Every place that changed hands is a sample of one smooth function: the time at
 * which control passed. We interpolate it with radial basis functions (kernel r,
 * linear trend) over the theatre and store it as a raster. The front at any moment
 * is the line where that function equals now, so it moves continuously, passes every
 * documented place at the documented time and changes when a single date is corrected.
 * Where it stood still, the days it waited are added behind the line.
 *
 * An advance whose places had all fallen before it begins is a front that already stands: the
 * land up to its `limit` is held from the first moment on.
 *
 * An advance that `regains` drives out an occupier, see `winsBack`. Its places were in the
 * hands of the opponent before, whose colour is `foe`, and get the colour of their country back.
 */
export function buildFront(
  record: AtlasRecord,
  rows: TerritoryRow[],
  color: string,
  colorOf: (row: TerritoryRow) => string = () => '#ffffff',
  foe = '#ffffff',
  regains = winsBack(record, [record]),
  chapter = chapterOf(record, [record]),
): Uint8Array {
  const advance = record.components.advance;
  if (!advance) throw new Error(`${record.id} has no advance component`);
  const when = parseDate(advance.theatre.at).earliest;
  const { dataset, entities, bbox } = advance.theatre;
  const theatre = entities.flatMap((entity) => {
    const found = rows.filter(
      (r) => r.dataset === dataset && r.entity === entity && r.from <= when && when < r.to,
    );
    const [row] = found;
    if (!row) throw new Error(`${record.id}: ${entity} not found at ${advance.theatre.at}`);
    // Only the parts of a state together are its land.
    return row.part ? found : [row];
  });

  // Land that is won back belongs to its country again, whoever won it.
  const taker = (row: TerritoryRow) => (regains ? colorOf(row) : color);
  const colors = entities.map((entity) =>
    taker(theatre.find((row) => row.entity === entity) as TerritoryRow),
  );

  const bounds = bbox ? boxBounds(bbox) : mercatorBounds(theatre);
  const [west, north, east, south] = bounds;
  const start = startOf(advance);

  // Kilometres in a local plane keep the kernel isotropic.
  const middle = latitudeOf((north + south) / 2);
  const kmPerUnit = 40075 * Math.cos((middle * Math.PI) / 180);
  const width = Math.max(LEAST, Math.round(((east - west) * kmPerUnit) / CELL));
  const height = Math.round((width * (south - north)) / (east - west));
  const slack = Math.min(SLACK, (east - west) * kmPerUnit * SLACK_PER_KM);
  const project = (p: LonLat) => {
    const [x, y] = mercator(p);
    return { x: (x - west) * kmPerUnit, y: (y - north) * kmPerUnit };
  };

  const samples: Sample[] = [];
  for (const { t, line } of advance.origin) {
    for (const p of densify(line, 14))
      samples.push({ ...project(p), t: parseDate(t).earliest - start });
  }
  const places = advance.anchors.map(({ place, at, t: text }) => {
    const t = takenAt(text);
    const land = theatre.find((row) => contains(row, at)) ?? nearest(theatre, at);
    return { name: place, at, t, before: regains ? foe : colorOf(land), after: taker(land) };
  });
  const pockets = advance.pockets.map((p) => ({
    ...project(p.at),
    r: p.radiusKm,
    encircled: parseDate(p.encircled).earliest - start,
    fell: parseDate(p.fell).latest - start,
    falling: parseDate(p.fell).earliest - start,
  }));
  // A town that falls together with its pocket says nothing about the front, which passed it
  // days before. As a sample it would hold back the land around.
  const passed = ({ x, y, t }: Sample) =>
    pockets.some((p) => t >= p.falling && Math.hypot(x - p.x, y - p.y) < p.r);
  const taken = places.map(({ at, t }): Sample => ({ ...project(at), t: t - start }));
  const towns = taken.filter((town) => !passed(town));
  samples.push(...towns);
  const halts = restingLines(advance.halts, project, start, towns, () =>
    interpolate(samples, slack),
  );
  // The surface describes a front that never rests. The days it did are added behind each line,
  // so that a wait of weeks does not make the surface swing next to it.
  const moving = interpolate(
    [
      ...samples.map((s) => ({ ...s, t: s.t - delay(s, halts) })),
      // A line can lie behind another one and still feel the longer wait there. Its own dates
      // include that already, so what exceeds its own wait is taken off.
      ...halts.flatMap((halt) => {
        const others = halts.filter((other) => other !== halt);
        return halt.line
          .filter((_, i) => i % 2 === 0)
          .map((p) => ({ ...p, t: halt.from - Math.max(0, delay(p, others) - halt.days) }));
      }),
    ],
    slack,
  );
  const standing = stands(advance);
  const field = (x: number, y: number) => (standing ? 0 : moving(x, y) + delay({ x, y }, halts));

  const limit = advance.limit?.map(project);
  // A winding limit can run past the middle of all places, so every place has a vote on the side.
  const sign = limit
    ? Math.sign(samples.reduce((n, s) => n + Math.sign(signedDistance(s, limit)), 0))
    : 0;
  // The field counts to 65,535. A campaign of half a year is stored in steps of a few minutes.
  const last = Math.max(
    ...taken.map((town) => town.t),
    ...halts.map((halt) => halt.from + halt.days),
    advance.heldUntil ? parseDate(advance.heldUntil).earliest - start : 0,
  );
  const unitsPerDay = Math.min(FINEST, Math.floor((NEVER - 1) / (last * 1.1)));

  const cellKm = ((east - west) * kmPerUnit) / width;
  const arrivals = new Float64Array(width * height);
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) {
      const [x, y] = [(i + 0.5) * cellKm, (j + 0.5) * cellKm];
      let t = Math.max(0, field(x, y));
      if (limit) {
        const beyond = -sign * signedDistance({ x, y }, limit);
        // A steep ramp instead of a step keeps the line smooth when it is filtered. The longer the
        // campaign, the steeper, or a front that rests for months would creep across the limit.
        if (beyond > 0) t += beyond * Math.max(2, last / 10);
      }
      arrivals[j * width + i] = t;
    }
  }
  const departures = advance.origin
    .flatMap(({ line }) => densify(line, cellKm / 2).map(project))
    .map(({ x, y }) => ({ i: Math.floor(x / cellKm), j: Math.floor(y / cellKm) }))
    .filter(({ i, j }) => i >= 0 && i < width && j >= 0 && j < height)
    .map(({ i, j }) => j * width + i);
  reachInOrder(arrivals, width, departures);

  const out = new Uint16Array(width * height);
  let end = 0;
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) {
      const [x, y] = [(i + 0.5) * cellKm, (j + 0.5) * cellKm];
      let t = arrivals[j * width + i] ?? 0;
      for (const pocket of pockets) {
        const d = Math.hypot(x - pocket.x, y - pocket.y) / pocket.r;
        // The ring gives way slowly at first and collapses at the end.
        if (d < 1) t = Math.max(t, pocket.fell + (pocket.encircled - pocket.fell) * d ** 4);
      }
      out[j * width + i] = Math.min(NEVER - 1, Math.round(t * unitsPerDay));
      if (t < Math.max(60, last)) end = Math.max(end, t);
    }
  }

  const held = advance.heldUntil ? parseDate(advance.heldUntil).earliest : start + end;
  const finish = parseSpan(record.time).end?.latest ?? held;
  const meta: FrontMeta = {
    record: record.id,
    actor: advance.actor,
    bounds,
    width,
    height,
    unitsPerDay,
    start,
    ...chapter,
    rest: Math.min(held, Math.max(finish, ...advance.anchors.map((a) => parseDate(a.t).latest))),
    end: held,
    theatre: { dataset, entities, at: when },
    colors,
    regains,
    places,
  };
  // Neighbouring cells differ little: store differences, the client adds them up again.
  const delta = out.map(
    (v, i) => (v - (i % width === 0 ? (out[i - width] ?? 0) : (out[i - 1] ?? 0))) & 0xffff,
  );
  return encodePack(meta, { field: delta });
}

type Advance = NonNullable<AtlasRecord['components']['advance']>;

/** The first day of an advance is its first line of departure. */
const startOf = ({ origin }: Advance) => Math.min(...origin.map((o) => parseDate(o.t).earliest));

const earliest = (advances: Advance[]): Advance | undefined =>
  advances.toSorted((a, b) => startOf(a) - startOf(b))[0];

/** A place taken "on the 6th" fell some time that day; noon is the unbiased guess. */
const takenAt = (text: string) => {
  const date = parseDate(text);
  return date.precision === 'minute' ? date.earliest : (date.earliest + date.latest) / 2;
};

/** Whether all places had fallen before the advance begins, so that it only holds what it has. */
const stands = (advance: Advance) =>
  advance.anchors.every(({ t }) => takenAt(t) <= startOf(advance));

/**
 * Whether an advance frees a country instead of occupying it. A state does so in its own country.
 * Elsewhere it is whoever fights the first to have invaded it: the Germans who drove the British
 * out of Libya gave it back to Italy, and the British who drove Rommel out of Egypt gave it back
 * to Egypt. A front that already stands when its chapter begins says who the occupier is from then
 * on: in 1943 the British came to Italy as enemies, in 1944 they freed it from the Germans.
 */
export function winsBack(record: AtlasRecord, all: AtlasRecord[]): boolean {
  const advance = record.components.advance;
  if (!advance) return false;
  const { dataset, entities } = advance.theatre;
  if (entities.some((entity) => advance.actor === `state:${entity}`)) return true;
  const advances = all.flatMap(({ components }) => components.advance ?? []);
  const theatre = JSON.stringify(advance.theatre);
  const chapter = earliest(advances.filter((a) => JSON.stringify(a.theatre) === theatre));
  // Who holds the land when a chapter begins is the occupier, whatever happened before.
  const first =
    chapter && stands(chapter)
      ? chapter
      : earliest(
          advances.filter(
            (a) =>
              a.theatre.dataset === dataset &&
              a.theatre.entities.some((entity) => entities.includes(entity)),
          ),
        );
  return (
    first !== undefined && first.actor !== advance.actor && advance.against.includes(first.actor)
  );
}

type Box = [west: number, south: number, east: number, north: number];

/** A theatre without a frame covers all of its land. */
function overlap(a: Box | undefined, b: Box | undefined): boolean {
  return !a || !b || (a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]);
}

/**
 * A long war is told in chapters. The fronts of one theatre are drawn together, and where they end,
 * those of another one on the same land can take over. Then the days are counted on, and the old
 * line makes way at once.
 */
export function chapterOf(
  record: AtlasRecord,
  all: AtlasRecord[],
): Pick<FrontMeta, 'since' | 'passes'> {
  const chapters = [
    ...Map.groupBy(
      all.flatMap(({ components }) => components.advance ?? []),
      ({ theatre }) => JSON.stringify(theatre),
    ),
  ].map(([id, fronts]) => ({
    id,
    ...(fronts[0] as (typeof fronts)[number]).theatre,
    start: Math.min(...fronts.map(startOf)),
    end: Math.max(...fronts.map((a) => (a.heldUntil ? parseDate(a.heldUntil).earliest : Infinity))),
  }));
  type Chapter = (typeof chapters)[number];
  const follows = (later: Chapter, earlier: Chapter) =>
    later.start === earlier.end &&
    earlier.start < later.start &&
    later.dataset === earlier.dataset &&
    overlap(later.bbox, earlier.bbox) &&
    later.entities.some((entity) => earlier.entities.includes(entity));
  const since = (chapter: Chapter): number =>
    Math.min(chapter.start, ...chapters.filter((c) => follows(chapter, c)).map(since));
  const own = chapters.find((c) => c.id === JSON.stringify(record.components.advance?.theatre));
  if (!own) throw new Error(`${record.id} has no advance component`);
  return { since: since(own), passes: chapters.some((c) => follows(c, own)) };
}

/**
 * No place falls before the front has got there. Next to steep steps the surface can dip,
 * and a dip would show as an island ahead of the line. Spreading from the lines of departure,
 * earliest cell first, raises every dip to the day it could be reached.
 */
export function reachInOrder(arrivals: Float64Array, width: number, departures: number[]): void {
  const at = (cell: number) => arrivals[cell] ?? 0;
  const seen = new Uint8Array(arrivals.length);
  const heap: number[] = [];
  const push = (cell: number) => {
    let k = heap.push(cell) - 1;
    while (k > 0) {
      const up = (k - 1) >> 1;
      if (at(heap[up] as number) <= at(cell)) break;
      heap[k] = heap[up] as number;
      k = up;
    }
    heap[k] = cell;
  };
  const pop = (): number => {
    const top = heap[0] as number;
    const last = heap.pop() as number;
    if (heap.length === 0) return top;
    let k = 0;
    for (;;) {
      let down = 2 * k + 1;
      if (down >= heap.length) break;
      if (down + 1 < heap.length && at(heap[down + 1] as number) < at(heap[down] as number)) down++;
      if (at(heap[down] as number) >= at(last)) break;
      heap[k] = heap[down] as number;
      k = down;
    }
    heap[k] = last;
    return top;
  };
  for (const cell of departures) {
    if (seen[cell]) continue;
    seen[cell] = 1;
    push(cell);
  }
  while (heap.length > 0) {
    const cell = pop();
    const column = cell % width;
    const next = [cell - width, cell + width];
    if (column > 0) next.push(cell - 1);
    if (column < width - 1) next.push(cell + 1);
    for (const n of next) {
      if (n < 0 || n >= arrivals.length || seen[n]) continue;
      seen[n] = 1;
      arrivals[n] = Math.max(at(n), at(cell));
      push(n);
    }
  }
}

export const mercator = ([lon, lat]: LonLat): [number, number] => [
  (lon + 180) / 360,
  0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI),
];
const latitudeOf = (y: number) =>
  (Math.atan(Math.exp((0.5 - y) * 2 * Math.PI)) * 360) / Math.PI - 90;

interface Halt {
  line: Point[];
  from: number;
  days: number;
  /** Which side of the line, as `offsetFrom` counts it, was reached only after the halt. */
  far: 1 | -1;
}

/**
 * The lines on which the front stood still. Which side the attacker came from does not have
 * to be written down: it is the one the other places reach first. A town on the line belongs
 * to one bank, and its date says to which: the line bends around it.
 */
function restingLines(
  halts: NonNullable<AtlasRecord['components']['advance']>['halts'],
  project: (p: LonLat) => Point,
  start: Instant,
  towns: Sample[],
  surface: () => (x: number, y: number) => number,
): Halt[] {
  if (halts.length === 0) return [];
  const field = surface();
  return halts.map(({ from, until, line }) => {
    const points = densify(line, 7).map(project);
    const normals = points.map((p, i) => {
      const a = points[Math.max(0, i - 1)] ?? p;
      const b = points[Math.min(points.length - 1, i + 1)] ?? p;
      const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      return { x: -(b.y - a.y) / length, y: (b.x - a.x) / length };
    });
    const along = points.map((p, i) => ({ p, n: normals[i] as Point }));
    // Judged a good way off the line and for all of it at once, so that a single bend cannot flip it.
    const lead = along.reduce(
      (sum, { p, n }) =>
        sum +
        field(p.x + n.x * JUDGE, p.y + n.y * JUDGE) -
        field(p.x - n.x * JUDGE, p.y - n.y * JUDGE),
      0,
    );
    const far = lead > 0 ? 1 : -1;
    const [begin, end] = [parseDate(from).earliest - start, parseDate(until).earliest - start];
    const bent = along.map(({ p, n }) => {
      const town = towns
        .filter((s) => Math.hypot(s.x - p.x, s.y - p.y) < BANK * 2)
        .sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
      if (!town) return p;
      const offset = (town.x - p.x) * n.x + (town.y - p.y) * n.y;
      const side = town.t < (begin + end) / 2 ? -far : far;
      const move = side * Math.min(0, side * offset - BANK);
      return { x: p.x + n.x * move, y: p.y + n.y * move };
    });
    return { line: bent, from: begin, days: end - begin, far };
  });
}

/**
 * How many days later a point was reached because the front stood still before it. Full right
 * behind the line, fading with the distance, and nothing where one could walk around its end.
 */
function delay(p: Point, halts: Halt[]): number {
  let most = 0;
  for (const { line, days, far } of halts) {
    const { distance, across, end } = offsetFrom(p, line);
    const beyond = Math.sign(across) * far * distance;
    // A short ramp instead of a step keeps the line smooth when it is filtered.
    const crossed = Math.max(0, Math.min(1, 0.5 + beyond / (2 * RAMP)));
    const near = Math.max(0, 1 - Math.max(0, beyond) / FADE);
    const around = end && distance > 0 ? Math.abs(across) / distance : 1;
    most = Math.max(most, days * crossed * near * around);
  }
  return most;
}

const STEP = 360 / 2 ** 22;
const toGrid = ([lon, lat]: LonLat): LonLat => [(lon + 180) / STEP, (lat + 90) / STEP];

function contains(row: TerritoryRow, at: LonLat): boolean {
  const [x, y] = toGrid(at);
  let inside = false;
  for (const ring of row.polygons.flat()) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, ay] = ring[i] as LonLat;
      const [bx, by] = ring[j] as LonLat;
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
    }
  }
  return inside;
}

/** A harbour can lie just off a simplified coast; it belongs to the country it touches. */
function nearest(rows: TerritoryRow[], at: LonLat): TerritoryRow {
  const [x, y] = toGrid(at);
  const distance = (row: TerritoryRow) =>
    row.polygons
      .flat(2)
      .reduce((d, [px, py]) => Math.min(d, Math.hypot(px - x, py - y)), Number.POSITIVE_INFINITY);
  return [...rows].sort((a, b) => distance(a) - distance(b))[0] as TerritoryRow;
}

function boxBounds([west, south, east, north]: [
  number,
  number,
  number,
  number,
]): FrontMeta['bounds'] {
  return [...mercator([west, north]), ...mercator([east, south])];
}

function mercatorBounds(rows: TerritoryRow[]): FrontMeta['bounds'] {
  let [west, north, east, south] = [1, 1, 0, 0];
  for (const ring of rows.flatMap((row) => row.polygons.map((p) => p[0] ?? []))) {
    for (const [px, py] of ring) {
      const [x, y] = mercator([px * STEP - 180, py * STEP - 90]);
      [west, north, east, south] = [
        Math.min(west, x),
        Math.min(north, y),
        Math.max(east, x),
        Math.max(south, y),
      ];
    }
  }
  const pad = (east - west) * 0.02;
  return [west - pad, north - pad, east + pad, south + pad];
}

function densify(line: LonLat[], km: number): LonLat[] {
  return line.flatMap((p, i) => {
    const next = line[i + 1];
    if (!next) return [p];
    const n = Math.max(1, Math.round(distanceKm(p, next) / km));
    return Array.from(
      { length: n },
      (_, k): LonLat => [p[0] + ((next[0] - p[0]) * k) / n, p[1] + ((next[1] - p[1]) * k) / n],
    );
  });
}

/** `Math.hypot` guards against numbers that do not occur here, and that takes ten times as long. */
const length = (x: number, y: number) => Math.sqrt(x * x + y * y);

/** Distance to an open line; the sign tells the side. */
export function signedDistance(p: Point, line: Point[]): number {
  const { distance, across } = offsetFrom(p, line);
  return across < 0 ? -distance : distance;
}

/**
 * Where a point lies in relation to an open line: how far away, how far across, and whether
 * the closest part of the line is one of its ends. At a sharp corner two segments are equally
 * close, and only the one the point faces more squarely knows its side.
 */
function offsetFrom(p: Point, line: Point[]): { distance: number; across: number; end: boolean } {
  let distance = Number.POSITIVE_INFINITY;
  let across = 0;
  let end = false;
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i] as Point;
    const b = line[i + 1] as Point;
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const long = length(dx, dy) || 1;
    const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / long ** 2;
    const on = Math.max(0, Math.min(1, t));
    const d = length(p.x - a.x - on * dx, p.y - a.y - on * dy);
    const side = (dx * (p.y - a.y) - dy * (p.x - a.x)) / long;
    if (d < distance - 1e-9 || (d < distance + 1e-9 && Math.abs(side) > Math.abs(across))) {
      distance = Math.min(distance, d);
      across = side;
      end = (i === 0 && t < 0) || (i === line.length - 2 && t > 1);
    }
  }
  return { distance, across, end };
}

/**
 * Solves for weights w and trend a + bx + cy such that the surface meets every sample.
 * The small term on the diagonal lets contradicting neighbours average out instead of
 * folding the front.
 */
export function interpolate(samples: Sample[], slack = SLACK): (x: number, y: number) => number {
  const n = samples.length;
  const size = n + 3;
  const m = Array.from({ length: size }, () => new Float64Array(size + 1));
  for (let i = 0; i < n; i++) {
    const a = samples[i] as Sample;
    const row = m[i] as Float64Array;
    for (let j = 0; j < n; j++) {
      const b = samples[j] as Sample;
      row[j] = -length(a.x - b.x, a.y - b.y);
    }
    row[i] = slack;
    row.set([1, a.x, a.y, a.t], n);
    (m[n] as Float64Array)[i] = 1;
    (m[n + 1] as Float64Array)[i] = a.x;
    (m[n + 2] as Float64Array)[i] = a.y;
  }
  const w = solve(m);
  return (x, y) => {
    let sum = (w[n] ?? 0) + (w[n + 1] ?? 0) * x + (w[n + 2] ?? 0) * y;
    for (let i = 0; i < n; i++) {
      const s = samples[i] as Sample;
      sum -= (w[i] ?? 0) * length(x - s.x, y - s.y);
    }
    return sum;
  };
}

/** Gaussian elimination with partial pivoting on an augmented matrix. */
function solve(m: Float64Array[]): Float64Array {
  const n = m.length;
  const at = (r: number, c: number) => (m[r] as Float64Array)[c] ?? 0;
  for (let c = 0; c < n; c++) {
    let pivot = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(at(r, c)) > Math.abs(at(pivot, c))) pivot = r;
    if (Math.abs(at(pivot, c)) < 1e-12) throw new Error('The samples do not determine a front');
    [m[c], m[pivot]] = [m[pivot] as Float64Array, m[c] as Float64Array];
    const top = m[c] as Float64Array;
    for (let r = c + 1; r < n; r++) {
      const row = m[r] as Float64Array;
      const f = (row[c] ?? 0) / (top[c] ?? 1);
      if (f === 0) continue;
      for (let k = c; k <= n; k++) row[k] = (row[k] ?? 0) - f * (top[k] ?? 0);
    }
  }
  const x = new Float64Array(n);
  for (let r = n - 1; r >= 0; r--) {
    let sum = at(r, n);
    for (let c = r + 1; c < n; c++) sum -= at(r, c) * (x[c] ?? 0);
    x[r] = sum / at(r, r);
  }
  return x;
}
