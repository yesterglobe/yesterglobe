import { type Instant, parseDate } from '@atlas/chronology';
import { type AtlasRecord, encodePack, type FrontMeta, type LonLat } from '@atlas/format';
import { distanceKm } from '../check.ts';
import type { TerritoryRow } from './territories.ts';

const WIDTH = 384;
export const NEVER = 65535;
/** Half the width of the strip in which the front creeps while it stands still, in km. */
const REST = 2.5;
/** One unit of the stored field is a thousandth of a day, about a minute and a half. */
export const UNITS_PER_DAY = 1000;

interface Sample {
  x: number;
  y: number;
  t: number;
  /** How far the surface may miss this sample to stay smooth. */
  slack?: number;
}

/**
 * Computes a front from dated places.
 *
 * Every place that changed hands is a sample of one smooth function: the time at
 * which control passed. We interpolate it with radial basis functions (kernel r,
 * linear trend) over the theatre and store it as a raster. The front at any moment
 * is the line where that function equals now, so it moves continuously, passes every
 * documented place at the documented time and changes when a single date is corrected.
 * Where it stood still, both banks of the line are samples: one reached when the front
 * arrived, the other when it moved on.
 */
export function buildFront(
  record: AtlasRecord,
  rows: TerritoryRow[],
  color: string,
  colorOf: (row: TerritoryRow) => string = () => '#ffffff',
): Uint8Array {
  const advance = record.components.advance;
  if (!advance) throw new Error(`${record.id} has no advance component`);
  const when = parseDate(advance.theatre.at).earliest;
  const { dataset, entities, bbox } = advance.theatre;
  const theatre = entities.map((entity) => {
    const row = rows.find(
      (r) => r.dataset === dataset && r.entity === entity && r.from <= when && when < r.to,
    );
    if (!row) throw new Error(`${record.id}: ${entity} not found at ${advance.theatre.at}`);
    return row;
  });

  const bounds = bbox ? boxBounds(bbox) : mercatorBounds(theatre);
  const [west, north, east, south] = bounds;
  const height = Math.round((WIDTH * (south - north)) / (east - west));
  const start = Math.min(...advance.origin.map((o) => parseDate(o.t).earliest));

  // Kilometres in a local plane keep the kernel isotropic.
  const middle = latitudeOf((north + south) / 2);
  const kmPerUnit = 40075 * Math.cos((middle * Math.PI) / 180);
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
    const date = parseDate(text);
    // A place taken "on the 6th" fell some time that day; noon is the unbiased guess.
    const t = date.precision === 'minute' ? date.earliest : (date.earliest + date.latest) / 2;
    const before = theatre.find((row) => contains(row, at)) ?? nearest(theatre, at);
    return { name: place, at, t, before: colorOf(before) };
  });
  const towns = places.map(({ at, t }): Sample => ({ ...project(at), t: t - start }));
  samples.push(...towns);
  if (advance.halts.length > 0) {
    const still = banks(advance.halts, project, start, towns, interpolate(samples));
    samples.push(...still);
    // Days or weeks lie between two banks a few kilometres apart. That is a fact here, not noise.
    for (const s of samples)
      if (still.some((b) => Math.hypot(b.x - s.x, b.y - s.y) < REST * 3)) s.slack = 0.1;
  }
  const field = interpolate(samples);

  const limit = advance.limit?.map(project);
  const inside = limit && centroid(samples);
  const sign = limit && inside ? Math.sign(signedDistance(inside, limit)) : 0;
  const pockets = advance.pockets.map((p) => ({
    ...project(p.at),
    r: p.radiusKm,
    encircled: parseDate(p.encircled).earliest - start,
    fell: parseDate(p.fell).latest - start,
  }));

  const out = new Uint16Array(WIDTH * height);
  let end = 0;
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < WIDTH; i++) {
      const x = ((i + 0.5) / WIDTH) * (east - west) * kmPerUnit;
      const y = ((j + 0.5) / height) * (south - north) * kmPerUnit;
      let t = Math.max(0, field(x, y));
      if (limit) {
        const beyond = -sign * signedDistance({ x, y }, limit);
        // A steep ramp instead of a step keeps the line smooth when it is filtered.
        if (beyond > 0) t += beyond * 2;
      }
      for (const pocket of pockets) {
        const d = Math.hypot(x - pocket.x, y - pocket.y) / pocket.r;
        // The ring gives way slowly at first and collapses at the end.
        if (d < 1) t = Math.max(t, pocket.fell + (pocket.encircled - pocket.fell) * d ** 4);
      }
      out[j * WIDTH + i] = Math.min(NEVER - 1, Math.round(t * UNITS_PER_DAY));
      if (t < 60) end = Math.max(end, t);
    }
  }

  const held = advance.heldUntil ? parseDate(advance.heldUntil).earliest : start + end;
  const meta: FrontMeta = {
    record: record.id,
    actor: advance.actor,
    bounds,
    width: WIDTH,
    height,
    start,
    end: held,
    theatre: { dataset, entities },
    color,
    places,
  };
  // Neighbouring cells differ little: store differences, the client adds them up again.
  const delta = out.map(
    (v, i) => (v - (i % WIDTH === 0 ? (out[i - WIDTH] ?? 0) : (out[i - 1] ?? 0))) & 0xffff,
  );
  return encodePack(meta, { field: delta });
}

export const mercator = ([lon, lat]: LonLat): [number, number] => [
  (lon + 180) / 360,
  0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI),
];
const latitudeOf = (y: number) =>
  (Math.atan(Math.exp((0.5 - y) * 2 * Math.PI)) * 360) / Math.PI - 90;

/**
 * Both sides of every line on which the front stood still. Which side the attacker
 * came from does not have to be written down: it is the one the other places reach first.
 * A town on the line belongs to one bank, and its date says to which. The line bends
 * around it, and the town speaks for its bank.
 */
function banks(
  halts: NonNullable<AtlasRecord['components']['advance']>['halts'],
  project: (p: LonLat) => { x: number; y: number },
  start: Instant,
  towns: Sample[],
  field: (x: number, y: number) => number,
): Sample[] {
  return halts.flatMap(({ from, until, line }) => {
    const points = densify(line, 14).map(project);
    const normals = points.map((p, i) => {
      const a = points[Math.max(0, i - 1)] ?? p;
      const b = points[Math.min(points.length - 1, i + 1)] ?? p;
      const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      return { x: -(b.y - a.y) / length, y: (b.x - a.x) / length };
    });
    // Judged a good way off the line and for all of it at once, so that a single bend cannot flip it.
    const lead = points.reduce((sum, p, i) => {
      const n = normals[i] as { x: number; y: number };
      const d = REST * 9;
      return sum + field(p.x + n.x * d, p.y + n.y * d) - field(p.x - n.x * d, p.y - n.y * d);
    }, 0);
    const ahead = lead <= 0 ? -1 : 1;
    const arrival = parseDate(from).earliest - start;
    const departure = parseDate(until).earliest - start;
    return points.flatMap((p, i) => {
      const n = normals[i] as { x: number; y: number };
      const bank = (offset: number, t: number): Sample => ({
        x: p.x + n.x * ahead * offset,
        y: p.y + n.y * ahead * offset,
        t,
      });
      const town = towns
        .map((s) => ({ t: s.t, away: Math.hypot(s.x - p.x, s.y - p.y), s }))
        .filter((s) => s.away < REST * 2)
        .sort((a, b) => a.away - b.away)[0];
      if (!town) return [bank(-REST, arrival), bank(REST, departure)];
      const offset = ((town.s.x - p.x) * n.x + (town.s.y - p.y) * n.y) * ahead;
      // The town keeps some ground around it, wider than a cell of the raster.
      return town.t < (arrival + departure) / 2
        ? [bank(offset + REST, town.t), bank(Math.max(REST, offset + REST * 3), departure)]
        : [bank(offset - REST, town.t), bank(Math.min(-REST, offset - REST * 3), arrival)];
    });
  });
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

const centroid = (points: { x: number; y: number }[]) => ({
  x: points.reduce((n, p) => n + p.x, 0) / points.length,
  y: points.reduce((n, p) => n + p.y, 0) / points.length,
});

/**
 * Distance to an open line; the sign tells the side. At a sharp corner two segments
 * are equally close, and only the one the point faces more squarely knows its side.
 */
export function signedDistance(
  p: { x: number; y: number },
  line: { x: number; y: number }[],
): number {
  let best = Number.POSITIVE_INFINITY;
  let offset = 0;
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i] as { x: number; y: number };
    const b = line[i + 1] as { x: number; y: number };
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const length = Math.hypot(dx, dy) || 1;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length ** 2));
    const d = Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
    const across = (dx * (p.y - a.y) - dy * (p.x - a.x)) / length;
    if (d < best - 1e-9 || (d < best + 1e-9 && Math.abs(across) > Math.abs(offset))) {
      best = Math.min(best, d);
      offset = across;
    }
  }
  return offset < 0 ? -best : best;
}

/**
 * Solves for weights w and trend a + bx + cy such that the surface meets every sample.
 * The small term on the diagonal lets contradicting neighbours average out instead of
 * folding the front.
 */
export function interpolate(samples: Sample[]): (x: number, y: number) => number {
  const n = samples.length;
  const size = n + 3;
  const m = Array.from({ length: size }, () => new Float64Array(size + 1));
  for (let i = 0; i < n; i++) {
    const a = samples[i] as Sample;
    const row = m[i] as Float64Array;
    for (let j = 0; j < n; j++) {
      const b = samples[j] as Sample;
      row[j] = -Math.hypot(a.x - b.x, a.y - b.y);
    }
    row[i] = a.slack ?? 1.5;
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
      sum -= (w[i] ?? 0) * Math.hypot(x - s.x, y - s.y);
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
