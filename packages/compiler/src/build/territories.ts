import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fromCivil, type Instant, ONGOING, parseDate, parseSpan, toCivil } from '@atlas/chronology';
import {
  type Dataset,
  encodePack,
  type I18nText,
  type LonLat,
  type TerritoriesMeta,
  TerritoryProperties,
  VarintWriter,
} from '@atlas/format';
import polylabel from 'polylabel';
import { topology } from 'topojson-server';
import { z } from 'zod';
import {
  type Box,
  bounds,
  insideOf,
  overlap,
  type Polygon,
  pointInPolygon,
  pointsIn,
  type Ring,
  ringArea,
  ringsOf,
  samePoint,
} from '../geo/rings.ts';
import type { Atlas } from '../load.ts';
import { download } from '../net.ts';
import { DATASETS_DIR } from '../paths.ts';
import { readFirstZipEntry } from '../zip.ts';
import { handOver, readHandovers } from './handover.ts';
import { unite } from './union.ts';

/** Coordinates are snapped to a grid of 2^22 steps around the globe, about 10 m. */
const BITS = 22;
const STEP = 360 / 2 ** BITS;

export interface TerritoryRow {
  entity: string;
  name: I18nText;
  wikidata?: string;
  dataset: string;
  from: Instant;
  to: Instant;
  polygons: Polygon[];
  /** A part of a state that is divided into parts with names of their own, such as Virginia. */
  part?: true;
  /** The land of a people, which lies across the borders of states and replaces none. */
  people?: true;
}

export interface TerritoryBuild {
  pack: Uint8Array;
  /** Polygons in grid coordinates, for everything that needs an area to work in. */
  rows: TerritoryRow[];
  count: number;
  start: Instant;
  end: Instant;
  report: string;
}

/**
 * Turns every territory of every dataset into one shared space-time topology.
 *
 * Borders are stored as arcs. An arc is written once, no matter how many states on
 * either side or how many centuries use it. A part is a polygon made of arcs, a row
 * says which parts a state held from when to when. This is about twenty times
 * smaller than the polygons themselves, so the client can hold all of history and
 * needs no request to move through time.
 *
 * Blocks: arcs, parts, rowParts (varint streams), partArea (km²), partPole (x, y),
 * partAtSea (1 for an island in the open sea), rowEntity, rowFrom, rowTo (days).
 */
export async function buildTerritories(
  atlas: Atlas,
  atSea: (place: LonLat) => boolean,
): Promise<TerritoryBuild> {
  const rows = markParts(applyPriorities(await readRows(atlas), atlas.datasets), atlas);
  const arcs: [number, number][][] = [];
  const parts: { rings: number[][]; area: number; pole: [number, number] }[] = [];
  const partIds = new Map<string, number>();
  const held: Held[] = [];
  const idOf = (rings: number[][], polygon: Polygon) => {
    const key = JSON.stringify(rings);
    let id = partIds.get(key);
    if (id === undefined) {
      id = parts.length;
      partIds.set(key, id);
      parts.push({ rings, ...measure(polygon) });
    }
    return id;
  };

  // Borders of different datasets were drawn independently and share no lines.
  for (const dataset of new Set(rows.map((r) => r.dataset))) {
    const own = rows.filter((r) => r.dataset === dataset);
    const offset = arcs.length;
    const { arcs: found, objects } = topology({ all: collection(own) });
    for (const arc of found) arcs.push(arc as [number, number][]);
    const geometries = (objects.all as { geometries: { arcs: number[][][] }[] }).geometries;
    geometries.forEach((geometry, i) => {
      const row = own[i] as TerritoryRow;
      const ids = geometry.arcs.map((rings, j) => {
        const shifted = rings.map((ring) => ring.map((a) => (a < 0 ? ~(~a + offset) : a + offset)));
        return idOf(shifted, row.polygons[j] as Polygon);
      });
      held.push({ row, parts: [...new Set(ids)].sort((a, b) => a - b) });
    });
    for (const whole of wholes(held, dataset, atlas, parts, arcs, idOf)) held.push(whole);
  }

  const merged = mergeUnchanged(held);
  const entities = describeEntities(merged, parts, atlas);
  const index = new Map(entities.map((e, i) => [`${e.dataset}/${e.key}/${e.name.en}`, i]));

  const arcStream = new VarintWriter();
  let [x0, y0] = [0, 0];
  for (const arc of arcs) {
    arcStream.unsigned(arc.length);
    let [x, y] = [x0, y0];
    for (const point of arc) {
      arcStream.signed(point[0] - x);
      arcStream.signed(point[1] - y);
      [x, y] = point;
    }
    [x0, y0] = arc[0] as [number, number];
  }
  const partStream = new VarintWriter();
  let last = 0;
  for (const part of parts) {
    partStream.unsigned(part.rings.length);
    for (const ring of part.rings) {
      partStream.unsigned(ring.length);
      for (const ref of ring) {
        const arc = ref < 0 ? ~ref : ref;
        partStream.signed(arc - last);
        partStream.unsigned(ref < 0 ? 1 : 0);
        last = arc;
      }
    }
  }
  const rowStream = new VarintWriter();
  for (const { parts: ids } of merged) {
    rowStream.unsigned(ids.length);
    let previous = 0;
    for (const id of ids) {
      rowStream.unsigned(id - previous);
      previous = id;
    }
  }

  const meta: TerritoriesMeta = {
    bits: BITS,
    arcs: arcs.length,
    parts: parts.length,
    rows: merged.length,
    entities,
  };
  const pack = encodePack(meta, {
    arcs: arcStream.finish(),
    parts: partStream.finish(),
    rowParts: rowStream.finish(),
    partArea: Float32Array.from(parts, (p) => p.area),
    partPole: Int32Array.from(parts.flatMap((p) => p.pole)),
    partAtSea: Uint8Array.from(parts, (p) => Number(atSea(unsnap(p.pole)))),
    rowEntity: Uint16Array.from(
      merged,
      ({ row }) => index.get(`${row.dataset}/${row.entity}/${row.name.en}`) ?? 0,
    ),
    rowFrom: Int32Array.from(merged, ({ row }) => row.from),
    rowTo: Int32Array.from(merged, ({ row }) => row.to),
  });
  const before = rows.reduce(
    (n, r) => n + r.polygons.reduce((m, p) => m + p.reduce((k, ring) => k + ring.length, 0), 0),
    0,
  );
  const after = arcs.reduce((n, a) => n + a.length, 0);
  return {
    pack,
    rows,
    count: merged.length,
    start: Math.min(...rows.map((r) => r.from)),
    end: Math.max(...rows.map((r) => r.to)),
    report: `${merged.length} rows, ${entities.length} states, ${before} points reduced to ${after} shared`,
  };
}

const TITLE = (atlas: Atlas, entity: string) =>
  atlas.records.find(({ record }) => record.id === `state:${entity}`)?.record;

/**
 * `entity` says who holds the land, `name` what it is called. Where every piece a state holds
 * has a name of its own, and none that of the state, the pieces are its parts. Occupied land
 * with another name next to the state itself is not: the state is on the map already. Neither
 * is a zone of France next to "France", even if the record is about the Third Republic.
 */
export function markParts(rows: TerritoryRow[], atlas: Atlas): TerritoryRow[] {
  const states = new Map<string, TerritoryRow[]>();
  for (const row of rows) {
    const id = `${row.dataset}/${row.entity}`;
    states.set(id, [...(states.get(id) ?? []), row]);
  }
  const divided = new Set<TerritoryRow>();
  for (const own of states.values()) {
    if (new Set(own.map((r) => r.name.en)).size < 2) continue;
    const title = TITLE(atlas, own[0]?.entity ?? '')?.title;
    if (!title || own.some((r) => r.name.en === title.en)) continue;
    // A piece that was once all there was is the state itself, under another name than its record.
    const together = own.every(
      ({ from }) =>
        new Set(own.filter((r) => r.from <= from && r.to > from).map((r) => r.name.en)).size > 1,
    );
    if (together) for (const row of own) divided.add(row);
  }
  return rows.map((row) => (divided.has(row) ? { ...row, part: true } : row));
}

/** A row for the whole of each divided state, for every time in which its parts stayed the same. */
function wholes(
  held: Held[],
  dataset: string,
  atlas: Atlas,
  parts: { rings: number[][] }[],
  arcs: [number, number][][],
  idOf: (rings: number[][], polygon: Polygon) => number,
): Held[] {
  const divided = held.filter(({ row }) => row.dataset === dataset && row.part);
  const known = new Map<string, number[]>();
  const shapes = new Map<number, Polygon>();
  for (const { parts: ids } of divided)
    for (const id of ids)
      if (!shapes.has(id)) shapes.set(id, ringsOf(parts[id]?.rings ?? [], arcs));

  return [...new Set(divided.map(({ row }) => row.entity))].flatMap((entity) => {
    const own = divided.filter(({ row }) => row.entity === entity);
    const state = TITLE(atlas, entity);
    const days = [...new Set(own.flatMap(({ row }) => [row.from, row.to]))].sort((a, b) => a - b);
    return days.slice(0, -1).flatMap((from, i): Held[] => {
      const alive = own.filter(({ row }) => row.from <= from && row.to > from);
      const ids = [...new Set(alive.flatMap((h) => h.parts))].sort((a, b) => a - b);
      const sample = alive[0]?.row;
      if (!sample || !state) return [];
      const key = ids.join();
      let whole = known.get(key);
      if (!whole) {
        const pieces = ids.map((id) => ({
          rings: parts[id]?.rings ?? [],
          polygon: shapes.get(id) ?? [],
        }));
        const middle = (polygon: Polygon) => polylabel(polygon as number[][][], 20) as LonLat;
        whole = unite(pieces, arcs, middle).map(({ rings, polygon }) => idOf(rings, polygon));
        known.set(key, whole);
      }
      const { wikidata } = state.links ?? {};
      const row: TerritoryRow = {
        entity,
        name: state.title,
        ...(wikidata ? { wikidata } : {}),
        dataset,
        from,
        to: days[i + 1] ?? from,
        polygons: [],
      };
      return [{ row, parts: whole.sort((a, b) => a - b) }];
    });
  });
}

/** Names, links and rough importance (area × time) of all states in a dataset. */
export async function readStates(atlas: Atlas, dataset: string) {
  const own = { ...atlas, datasets: atlas.datasets.filter((d) => d.id === dataset) };
  const states = new Map<string, { name: string; wikidata?: string; weight: number }>();
  for (const row of await readRows(own)) {
    const state = states.get(row.name.en) ?? {
      name: row.name.en,
      ...(row.wikidata ? { wikidata: row.wikidata } : {}),
      weight: 0,
    };
    const area = row.polygons.reduce((n, p) => n + Math.abs(ringArea(p[0] ?? [])), 0) * STEP ** 2;
    state.weight += (area * (row.to - row.from)) / 365;
    states.set(row.name.en, state);
  }
  return [...states.values()];
}

async function readRows(atlas: Atlas): Promise<TerritoryRow[]> {
  const rows: TerritoryRow[] = [];
  for (const dataset of atlas.datasets) {
    const { end } = parseSpan(dataset.scope.time);
    const last = end ? toCivil(end.earliest).year : Infinity;
    for (const content of dataset.contents) {
      if (content.type !== 'territories') continue;
      const file = content.download
        ? await download(content.download.url, content.download.sha256)
        : path.join(DATASETS_DIR, dataset.id, content.path);
      const bytes = await readFile(file);
      const names = await readNames(path.join(DATASETS_DIR, dataset.id));
      const years = await readYears(path.join(DATASETS_DIR, dataset.id));
      const renamed = await readRenamed(path.join(DATASETS_DIR, dataset.id));
      const handovers = await readHandovers(path.join(DATASETS_DIR, dataset.id));
      const text = (file.endsWith('.zip') ? readFirstZipEntry(bytes) : bytes).toString('utf8');
      const { features } = JSON.parse(text) as GeoJSON.FeatureCollection<
        GeoJSON.Polygon | GeoJSON.MultiPolygon
      >;
      const own = features.flatMap((feature): TerritoryRow[] => {
        const row =
          content.adapter === 'cliopatria'
            ? fromCliopatria(feature, years, last)
            : fromAtlas(feature);
        const polygons = row ? snap(feature.geometry) : [];
        return row && polygons.length > 0 ? [{ ...row, dataset: dataset.id, polygons }] : [];
      });
      const called = own.flatMap((row) => rename(row, renamed));
      for (const row of handOver(called, handovers))
        rows.push({ ...row, name: { ...row.name, ...names[row.name.en] } });
    }
  }
  return rows;
}

/** Translations for a dataset we do not maintain ourselves; those made by hand win over imported ones. */
async function readNames(folder: string): Promise<Record<string, Record<string, string>>> {
  const files = ['names.wikidata.json', 'names.json']
    .map((f) => path.join(folder, f))
    .filter((f) => existsSync(f));
  const read = await Promise.all(files.map(async (f) => JSON.parse(await readFile(f, 'utf8'))));
  return Object.assign({}, ...read);
}

/**
 * A source that knows only years shows for all of 1941 what was true after the spring. Here
 * stands the day from which its picture of a year holds. Until then the year before stays.
 * With `only` this is true for these states alone, by the name in the source. A day in a later
 * year skips a picture that is wrong. Several days for one year stand in a list, the first that
 * fits a state counts.
 */
const Year = z.object({
  from: z.string(),
  only: z.array(z.string()).optional(),
  because: z.string(),
  source: z.url(),
});
const Years = z.record(z.string().regex(/^-?\d+$/), z.union([Year, z.array(Year)]));
export type Years = z.infer<typeof Years>;

async function readYears(folder: string): Promise<Years> {
  const file = path.join(folder, 'years.json');
  return existsSync(file) ? Years.parse(JSON.parse(await readFile(file, 'utf8'))) : {};
}

/**
 * The day from which a state in the source is another one, though its borders stay the same.
 * With `until` the source has the later name for an earlier time. With `bbox` the source is
 * wrong about one place only. With `to: null` it has land there that the state did not hold yet,
 * and without a `name` no state held it at all.
 */
const Renamed = z.array(
  z
    .object({
      name: z.string().optional().describe('The name in the source.'),
      from: z.string(),
      until: z.string().optional(),
      bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
      to: z
        .object({
          entity: z.string(),
          name: z.object({ de: z.string(), en: z.string() }),
          wikidata: z.string().optional(),
        })
        .nullable(),
      because: z.string(),
      source: z.url(),
    })
    .refine(({ name, bbox, to }) => name || (bbox && !to), 'Only a place can be without a state'),
);
export type Renamed = z.infer<typeof Renamed>;

async function readRenamed(folder: string): Promise<Renamed> {
  const file = path.join(folder, 'renamed.json');
  return existsSync(file) ? Renamed.parse(JSON.parse(await readFile(file, 'utf8'))) : [];
}

export function rename(row: TerritoryRow, renamed: Renamed): TerritoryRow[] {
  const known = renamed.filter(({ name = row.name.en }) => name === row.name.en);
  return known.reduce((all, change) => all.flatMap((r) => renameOnce(r, change)), [row]);
}

function renameOnce(row: TerritoryRow, change: Renamed[number]): TerritoryRow[] {
  if (row.name.en !== (change.name ?? row.name.en)) return [row];
  const from = Math.max(row.from, parseDate(change.from).earliest);
  const to = Math.min(row.to, change.until ? parseDate(change.until).earliest : row.to);
  const { bbox } = change;
  const meant = ([p]: Polygon) => {
    const [lon, lat] = unsnap(p?.[0] ?? [0, 0]);
    return !bbox || (lon >= bbox[0] && lat >= bbox[1] && lon <= bbox[2] && lat <= bbox[3]);
  };
  const polygons = row.polygons.filter(meant);
  if (to <= from || polygons.length === 0) return [row];
  const { wikidata: _, ...same } = row;
  const heir = change.to && headOf(change.to);
  return [
    { ...row, to: from },
    { ...row, from, to, polygons: row.polygons.filter((p) => !meant(p)) },
    ...(heir ? [{ ...same, ...heir, from, to, polygons }] : []),
    { ...row, from: to },
  ].filter((r) => r.from < r.to && r.polygons.length > 0);
}

const headOf = ({ entity, name, wikidata }: NonNullable<Renamed[number]['to']>) => ({
  entity,
  name,
  ...(wikidata ? { wikidata } : {}),
});

type RowHead = Omit<TerritoryRow, 'dataset' | 'polygons'>;

function fromAtlas(feature: GeoJSON.Feature): RowHead {
  const p = TerritoryProperties.parse(feature.properties);
  return {
    entity: p.entity,
    name: p.name,
    ...(p.entity.startsWith('people:') ? { people: true } : {}),
    ...(p.wikidata ? { wikidata: p.wikidata } : {}),
    from: parseDate(p.from).earliest,
    to: p.to ? parseDate(p.to).earliest : ONGOING,
  };
}

/**
 * Years are inclusive and count 1 BCE as -1. Names in brackets are alliances, not territories.
 * What stands in the last year of the source did not end there. It stays until we know better.
 */
export function fromCliopatria(
  feature: GeoJSON.Feature,
  years: Years = {},
  last = Infinity,
): RowHead | null {
  const p = feature.properties as {
    Name: string;
    FromYear: number;
    ToYear: number;
    Wikidata: string;
  };
  if (p.Name.startsWith('(')) return null;
  const begin = (year: number) => {
    const known = [years[year] ?? []].flat().find(({ only }) => !only || only.includes(p.Name));
    return known ? parseDate(known.from).earliest : fromCivil(year);
  };
  const astronomical = (year: number) => (year < 0 ? year + 1 : year);
  const from = begin(astronomical(p.FromYear));
  const to = p.ToYear >= last ? ONGOING : begin(astronomical(p.ToYear) + 1);
  if (to <= from) return null;
  return {
    entity: p.Name.toLowerCase()
      .normalize('NFD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, ''),
    name: { de: p.Name, en: p.Name },
    ...(p.Wikidata ? { wikidata: p.Wikidata } : {}),
    from,
    to,
  };
}

function snap(geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon): Polygon[] {
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  return polygons.flatMap((polygon) => {
    const rings = polygon.map((ring) => {
      const out: Ring = [];
      for (const p of ring) {
        const q: LonLat = [
          Math.round(((p[0] ?? 0) + 180) / STEP),
          Math.round(((p[1] ?? 0) + 90) / STEP),
        ];
        if (!samePoint(q, out.at(-1))) out.push(q);
      }
      return out;
    });
    return (rings[0]?.length ?? 0) < 4 ? [] : [rings.filter((ring) => ring.length >= 4)];
  });
}
const unsnap = (p: readonly number[]): LonLat => [
  (p[0] ?? 0) * STEP - 180,
  (p[1] ?? 0) * STEP - 90,
];

/** What counts as an island next to a more precise one, in square degrees. */
const ISLAND = 1;
const isIsland = (polygon: Polygon) => Math.abs(ringArea(polygon[0] ?? [])) * STEP ** 2 < ISLAND;

/**
 * Inside the scope of a more precise dataset, coarser ones give way. Work goes by
 * polygon: a colony outside the scope keeps its old row while the motherland is
 * replaced. A polygon that is only touched stays, and the precise one lies on top. Not so an
 * island: drawn roughly, it covers less than half of itself and would show around the precise one.
 * The land of peoples lies across all states. It takes nothing from them and loses nothing.
 */
/** Exported for its test. */
export function applyPriorities(rows: TerritoryRow[], datasets: Dataset[]): TerritoryRow[] {
  let result = rows.filter((r) => !r.people);
  const coarse = new Set(datasets.filter((d) => d.priority === 0).map((d) => d.id));
  for (const better of [...datasets].sort((a, b) => a.priority - b.priority)) {
    const scope = parseSpan(better.scope.time);
    const start = scope.start.earliest;
    const end = scope.end?.latest ?? ONGOING;
    if (better.priority === 0 || !result.some((r) => r.dataset === better.id)) continue;
    const box = better.scope.bbox;
    const inScope = (p: LonLat) => {
      if (!box) return true;
      const [lon, lat] = unsnap(p);
      return lon >= box[0] && lat >= box[1] && lon <= box[2] && lat <= box[3];
    };
    // Overseas parts of a state are no concern of a dataset about Europe. The Soviet Union is:
    // most of it lies in Asia, and yet it fills half of the map.
    const concerns = (p: Polygon) => {
      const here = share(p, inScope);
      return here > 0.1 || here * Math.abs(ringArea(p[0] ?? [])) * STEP ** 2 > 100;
    };
    const own = result
      .filter((r) => r.dataset === better.id)
      .map((r) => ({
        ...r,
        from: Math.max(r.from, start),
        to: Math.min(r.to, end),
        polygons: r.polygons.filter(concerns),
      }))
      .filter((r) => r.from < r.to && r.polygons.length > 0);
    const weaker = new Set(datasets.filter((d) => d.priority < better.priority).map((d) => d.id));
    const cover = own.flatMap(({ from, to, polygons }) =>
      polygons.map((polygon) => ({ polygon, box: bounds(polygon[0] ?? []), from, to })),
    );
    const others = result.flatMap((row): TerritoryRow[] => {
      if (row.dataset === better.id) return [];
      if (!weaker.has(row.dataset) || row.to <= start || row.from >= end) return [row];
      const turns = row.polygons.map((polygon) => turnsOf(polygon, cover, row));
      const days = [...new Set([row.from, ...turns.flat()])].sort((a, b) => a - b);
      const spans = days
        .filter((day) => day < row.to)
        .map((from) => ({
          from,
          // Nothing is covered at first, and each turn is the end of what was.
          covered: turns.map((own) => own.filter((day) => day <= from).length % 2 === 1),
        }));
      return spans.flatMap(({ from, covered }, i) =>
        uncovered({ ...row, from, to: spans[i + 1]?.from ?? row.to }, covered),
      );
    });
    // What the better dataset does not show on some day stays as it was, on that day.
    function uncovered(row: TerritoryRow, covered: boolean[]): TerritoryRow[] {
      if (!covered.includes(true)) return [row];
      const area = (keep: boolean) =>
        row.polygons.reduce(
          (sum, p, i) => sum + (covered[i] === keep ? Math.abs(ringArea(p[0] ?? [])) : 0),
          0,
        );
      const mostlyCovered = coarse.has(row.dataset) && area(true) > area(false);
      const remaining = row.polygons.filter(
        // Small islands of a replaced state would otherwise stay behind in its old colour.
        // Cuba is none: the United States held it for years, and only the old picture knows.
        // A dataset that is better than the coarse one names the holder of every island itself.
        (polygon, i) =>
          !covered[i] &&
          !(mostlyCovered && isIsland(polygon) && inScope(polygon[0]?.[0] ?? [0, 0])),
      );
      return [
        { ...row, to: Math.min(row.to, start) },
        { ...row, from: Math.max(row.from, start), to: Math.min(row.to, end), polygons: remaining },
        { ...row, from: Math.max(row.from, end) },
      ].filter((r) => r.from < r.to && r.polygons.length > 0);
    }
    result = [...others, ...own];
  }
  return [...result, ...rows.filter((r) => r.people)];
}

/** About how much of a polygon fulfils a condition, measured on a grid of points. */
function share(polygon: Polygon, condition: (p: LonLat) => boolean): number {
  const points = pointsIn(polygon);
  return points.filter(condition).length / points.length;
}

type Cover = { polygon: Polygon; box: Box; from: Instant; to: Instant };

/** The days from which a polygon lies on the land of others, and those from which it no longer does. */
function turnsOf(
  polygon: Polygon,
  cover: Cover[],
  { from, to }: { from: Instant; to: Instant },
): Instant[] {
  const box = bounds(polygon[0] ?? []);
  const near = cover
    .filter((c) => c.from < to && c.to > from && overlap(c.box, box))
    .map((c) => ({ ...c, holds: insideOf(c.polygon) }));
  if (near.length === 0) return [];
  const points = pointsIn(polygon);
  const changes = new Map<Instant, number>();
  const change = (day: Instant, by: number) => changes.set(day, (changes.get(day) ?? 0) + by);
  for (const p of points) {
    const spans = near
      .filter((c) => inBounds(p, c.box) && c.holds(p))
      .sort((a, b) => a.from - b.from);
    // A point counts once, however many hold it.
    let end = from;
    for (const span of spans) {
      const until = Math.min(span.to, to);
      if (until <= end) continue;
      change(Math.max(span.from, end), 1);
      change(until, -1);
      end = until;
    }
  }
  const limit = points.length * (isIsland(polygon) ? 0.1 : 0.5);
  const turns: Instant[] = [];
  let count = 0;
  for (const [day, by] of [...changes].sort((a, b) => a[0] - b[0])) {
    count += by;
    if (count > limit !== (turns.length % 2 === 1)) turns.push(day);
  }
  return turns;
}
const inBounds = (p: LonLat, b: Box) =>
  p[0] >= b[0] && p[1] >= b[1] && p[0] <= b[2] && p[1] <= b[3];

const collection = (rows: TerritoryRow[]): GeoJSON.FeatureCollection => ({
  type: 'FeatureCollection',
  features: rows.map((row) => ({
    type: 'Feature',
    properties: null,
    geometry: { type: 'MultiPolygon', coordinates: row.polygons },
  })),
});

function measure(polygon: Polygon): { area: number; pole: [number, number] } {
  const outer = polygon[0] ?? [];
  const pole = polylabel(polygon as number[][][], 400);
  const latitude = unsnap(outer[0] ?? [0, 0])[1];
  const kmPerStep = STEP * 111.32;
  const area =
    (Math.abs(ringArea(outer)) -
      polygon.slice(1).reduce((n, hole) => n + Math.abs(ringArea(hole)), 0)) *
    kmPerStep ** 2 *
    Math.cos((latitude * Math.PI) / 180);
  return { area, pole: [Math.round(pole[0] ?? 0), Math.round(pole[1] ?? 0)] };
}

type Held = { row: TerritoryRow; parts: number[] };

/** Joins neighbouring rows of a state whose territory did not change. */
function mergeUnchanged(held: Held[]): Held[] {
  const sorted = [...held].sort(
    (a, b) =>
      a.row.dataset.localeCompare(b.row.dataset) ||
      a.row.entity.localeCompare(b.row.entity) ||
      a.row.name.en.localeCompare(b.row.name.en) ||
      a.row.from - b.row.from,
  );
  const out: Held[] = [];
  for (const item of sorted) {
    const last = out.at(-1);
    if (
      last &&
      last.row.dataset === item.row.dataset &&
      last.row.entity === item.row.entity &&
      last.row.name.en === item.row.name.en &&
      last.row.to === item.row.from &&
      last.parts.join() === item.parts.join()
    ) {
      last.row = { ...last.row, to: item.row.to };
    } else out.push({ ...item });
  }
  return out;
}

/** Neighbours never share a colour: a greedy colouring over everyone who ever had a common border. */
function describeEntities(
  held: Held[],
  parts: { rings: number[][]; area: number; pole: [number, number] }[],
  atlas: Atlas,
): TerritoriesMeta['entities'] {
  const { actors, territoryPalette: palette } = atlas.presentation;
  interface Draft {
    key: string;
    dataset: string;
    names: Map<string, { name: I18nText; wikidata?: string; part?: true; people?: true }>;
    weight: number;
  }
  const drafts = new Map<string, Draft>();
  const users = new Map<number, Map<string, [Instant, Instant]>>();
  for (const { row, parts: ids } of held) {
    const id = `${row.dataset}/${row.entity}`;
    const area = ids.reduce((n, p) => n + (parts[p]?.area ?? 0), 0);
    const draft = drafts.get(id) ?? {
      key: row.entity,
      dataset: row.dataset,
      names: new Map(),
      weight: 0,
    };
    draft.weight += area * Math.sqrt(row.to - row.from);
    draft.names.set(row.name.en, {
      name: row.name,
      ...(row.wikidata ? { wikidata: row.wikidata } : {}),
      ...(row.part ? { part: true } : {}),
      ...(row.people ? { people: true } : {}),
    });
    drafts.set(id, draft);
    for (const p of ids) {
      for (const ref of parts[p]?.rings.flat() ?? []) {
        const arc = ref < 0 ? ~ref : ref;
        const use = users.get(arc) ?? new Map<string, [Instant, Instant]>();
        const span = use.get(id);
        use.set(
          id,
          span ? [Math.min(span[0], row.from), Math.max(span[1], row.to)] : [row.from, row.to],
        );
        users.set(arc, use);
      }
    }
  }
  const neighbours = new Map<string, Map<string, number>>();
  for (const use of users.values()) {
    const all = [...use];
    for (const [a, sa] of all) {
      for (const [b, sb] of all) {
        if (a === b || sa[0] >= sb[1] || sb[0] >= sa[1]) continue;
        const row = neighbours.get(a) ?? new Map<string, number>();
        row.set(b, (row.get(b) ?? 0) + 1);
        neighbours.set(a, row);
      }
    }
  }
  const chosen = new Map<string, number>();
  const colorOf = (id: string) =>
    actors[drafts.get(id)?.key ?? ''] ?? palette[chosen.get(id) ?? 0] ?? '#888888';
  const grounds = groundsOf(held, parts);
  // Peoples come last, because their stripes lie on the colours of the states.
  const inOrder = [...drafts].sort(
    ([a, x], [b, y]) => Number(grounds.has(a)) - Number(grounds.has(b)) || y.weight - x.weight,
  );
  for (const [id, draft] of inOrder) {
    const cost = palette.map((_, i) => ((hash(draft.key) + i * 7) % palette.length) * 0.01);
    for (const [other, shared] of neighbours.get(id) ?? []) {
      const color = chosen.get(other);
      if (color !== undefined) cost[color] = (cost[color] ?? 0) + 1 + shared;
    }
    for (const [ground, share] of grounds.get(id) ?? [])
      palette.forEach((color, i) => {
        cost[i] = (cost[i] ?? 0) + 20 * share * likeness(color, colorOf(ground));
      });
    chosen.set(id, cost.indexOf(Math.min(...cost)));
  }
  const priorities = new Map(atlas.datasets.map((d) => [d.id, d.priority]));
  const tones = tonesOf(held, parts);
  return [...drafts].flatMap(([id, { key, dataset, names }]) =>
    [...names.values()].map((named) => {
      const color = colorOf(id);
      const tone = tones.get(`${id}/${named.name.en}`);
      return {
        ...named,
        key,
        dataset,
        priority: priorities.get(dataset) ?? 0,
        color: tone === undefined ? color : shade(color, tone),
      };
    }),
  );
}

/** How much lighter or darker the parts of a state are than the state. */
const TONES = [0, 0.09, -0.09, 0.18, -0.18];

/**
 * Parts of one state have its colour in different tones. The map draws a border where two
 * colours meet, so a small difference makes a thin line, and the state stays one thing.
 */
function tonesOf(held: Held[], parts: { rings: number[][] }[]): Map<string, number> {
  const own = held.filter(({ row }) => row.part);
  const names = new Map<string, Set<number>>();
  for (const { row, parts: ids } of own) {
    const id = `${row.dataset}/${row.entity}/${row.name.en}`;
    const arcs = names.get(id) ?? new Set();
    for (const ref of ids.flatMap((p) => parts[p]?.rings.flat() ?? []))
      arcs.add(ref < 0 ? ~ref : ref);
    names.set(id, arcs);
  }
  const users = new Map<number, string[]>();
  for (const [id, arcs] of names)
    for (const arc of arcs) users.set(arc, [...(users.get(arc) ?? []), id]);
  const tones = new Map<string, number>();
  for (const [id, arcs] of [...names].sort((a, b) => b[1].size - a[1].size)) {
    const cost = TONES.map((_, i) => i * 0.01);
    for (const arc of arcs)
      for (const other of users.get(arc) ?? []) {
        const tone = tones.get(other);
        if (tone !== undefined) cost[TONES.indexOf(tone)] = (cost[TONES.indexOf(tone)] ?? 0) + 1;
      }
    tones.set(id, TONES[cost.indexOf(Math.min(...cost))] ?? 0);
  }
  return tones;
}

/** For each people the states that counted its land as theirs, with their share of the time. */
function groundsOf(
  held: Held[],
  parts: { pole: [number, number] }[],
): Map<string, Map<string, number>> {
  const states = held
    .filter(({ row }) => !row.people && row.polygons.length > 0)
    .flatMap(({ row }) => row.polygons.map((p) => ({ row, p, box: bounds(p[0] ?? []) })));
  const grounds = new Map<string, Map<string, number>>();
  for (const { row, parts: ids } of held) {
    if (!row.people) continue;
    const id = `${row.dataset}/${row.entity}`;
    const own = grounds.get(id) ?? new Map<string, number>();
    grounds.set(id, own);
    const pole = parts[ids[0] ?? -1]?.pole;
    if (!pole) continue;
    for (const { row: state, p, box } of states) {
      const days = Math.min(state.to, row.to) - Math.max(state.from, row.from);
      if (days <= 0 || !inBounds(pole, box) || !pointInPolygon(pole, p)) continue;
      const ground = `${state.dataset}/${state.entity}`;
      own.set(ground, (own.get(ground) ?? 0) + days);
    }
  }
  for (const own of grounds.values()) {
    const sum = [...own.values()].reduce((a, b) => a + b, 0);
    for (const [ground, days] of own) own.set(ground, days / sum);
  }
  return grounds;
}

const channelsOf = (color: string) =>
  [1, 3, 5].map((i) => Number.parseInt(color.slice(i, i + 2), 16));

/** 1 for the same colour, 0 for one that nobody confuses with it. */
function likeness(a: string, b: string): number {
  const other = channelsOf(b);
  return Math.max(0, 1 - Math.hypot(...channelsOf(a).map((c, i) => c - (other[i] ?? 0))) / 80);
}

function shade(color: string, tone: number): string {
  const channels = channelsOf(color);
  const goal = tone > 0 ? 255 : 0;
  const mixed = channels.map((c) => Math.round(c + (goal - c) * Math.abs(tone)));
  return `#${mixed.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}
