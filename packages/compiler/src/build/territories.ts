import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fromCivil, fromGregorian, type Instant, parseDate, parseSpan } from '@atlas/chronology';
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
import { type Polygon, pointInPolygon, type Ring, ringArea, samePoint } from '../geo/rings.ts';
import type { Atlas } from '../load.ts';
import { download } from '../net.ts';
import { DATASETS_DIR } from '../paths.ts';
import { readFirstZipEntry } from '../zip.ts';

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
 * rowEntity, rowFrom, rowTo (days).
 */
export async function buildTerritories(atlas: Atlas): Promise<TerritoryBuild> {
  const rows = applyPriorities(await readRows(atlas), atlas.datasets);
  const arcs: [number, number][][] = [];
  const parts: { rings: number[][]; area: number; pole: [number, number] }[] = [];
  const partIds = new Map<string, number>();
  const held: { row: TerritoryRow; parts: number[] }[] = [];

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
        const key = JSON.stringify(shifted);
        let id = partIds.get(key);
        if (id === undefined) {
          id = parts.length;
          partIds.set(key, id);
          parts.push({ rings: shifted, ...measure(row.polygons[j] as Polygon) });
        }
        return id;
      });
      held.push({ row, parts: [...new Set(ids)].sort((a, b) => a - b) });
    });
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
    for (const content of dataset.contents) {
      if (content.type !== 'territories') continue;
      const file = content.download
        ? await download(content.download.url, content.download.sha256)
        : path.join(DATASETS_DIR, dataset.id, content.path);
      const bytes = await readFile(file);
      const names = await readNames(path.join(DATASETS_DIR, dataset.id));
      const years = await readYears(path.join(DATASETS_DIR, dataset.id));
      const text = (file.endsWith('.zip') ? readFirstZipEntry(bytes) : bytes).toString('utf8');
      const { features } = JSON.parse(text) as GeoJSON.FeatureCollection<
        GeoJSON.Polygon | GeoJSON.MultiPolygon
      >;
      for (const feature of features) {
        const row =
          content.adapter === 'cliopatria' ? fromCliopatria(feature, years) : fromAtlas(feature);
        if (!row) continue;
        const polygons = snap(feature.geometry);
        if (polygons.length === 0) continue;
        const name = { ...row.name, ...names[row.name.en] };
        rows.push({ ...row, name, dataset: dataset.id, polygons });
      }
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
 */
const Years = z.record(
  z.string().regex(/^-?\d+$/),
  z.object({ from: z.string(), because: z.string(), source: z.url() }),
);
export type Years = z.infer<typeof Years>;

async function readYears(folder: string): Promise<Years> {
  const file = path.join(folder, 'years.json');
  return existsSync(file) ? Years.parse(JSON.parse(await readFile(file, 'utf8'))) : {};
}

type RowHead = Omit<TerritoryRow, 'dataset' | 'polygons'>;

function fromAtlas(feature: GeoJSON.Feature): RowHead {
  const p = TerritoryProperties.parse(feature.properties);
  return {
    entity: p.entity,
    name: p.name,
    ...(p.wikidata ? { wikidata: p.wikidata } : {}),
    from: parseDate(p.from).earliest,
    to: p.to ? parseDate(p.to).earliest : FUTURE,
  };
}
const FUTURE = fromGregorian(2100);

/** Years are inclusive and count 1 BCE as -1. Names in brackets are alliances, not territories. */
export function fromCliopatria(feature: GeoJSON.Feature, years: Years = {}): RowHead | null {
  const p = feature.properties as {
    Name: string;
    FromYear: number;
    ToYear: number;
    Wikidata: string;
  };
  if (p.Name.startsWith('(')) return null;
  const begin = (year: number) => {
    const day = years[year]?.from;
    return day ? parseDate(day).earliest : fromCivil(year);
  };
  const astronomical = (year: number) => (year < 0 ? year + 1 : year);
  return {
    entity: p.Name.toLowerCase()
      .normalize('NFD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, ''),
    name: { de: p.Name, en: p.Name },
    ...(p.Wikidata ? { wikidata: p.Wikidata } : {}),
    from: begin(astronomical(p.FromYear)),
    to: begin(astronomical(p.ToYear) + 1),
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

/**
 * Inside the scope of a more precise dataset, coarser ones give way. Work goes by
 * polygon: a colony outside the scope keeps its old row while the motherland is
 * replaced. A polygon that is only touched stays, and the precise one lies on top. Not so an
 * island: drawn roughly, it covers less than half of itself and would show around the precise one.
 */
/** Exported for its test. */
export function applyPriorities(rows: TerritoryRow[], datasets: Dataset[]): TerritoryRow[] {
  let result = rows;
  for (const better of [...datasets].sort((a, b) => a.priority - b.priority)) {
    const scope = parseSpan(better.scope.time);
    const start = scope.start.earliest;
    const end = scope.end?.latest ?? FUTURE;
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
    const cover = own.flatMap((r) =>
      r.polygons.map((polygon) => ({ polygon, box: bounds(polygon[0] ?? []) })),
    );
    const isCovered = (p: LonLat) =>
      cover.some((c) => inBounds(p, c.box) && pointInPolygon(p, c.polygon));

    const others = result.flatMap((row): TerritoryRow[] => {
      if (row.dataset === better.id) return [];
      if (!weaker.has(row.dataset) || row.to <= start || row.from >= end) return [row];
      const covered = row.polygons.map((polygon) => {
        const small = Math.abs(ringArea(polygon[0] ?? [])) * STEP ** 2 < ISLAND;
        return share(polygon, isCovered) > (small ? 0.1 : 0.5);
      });
      if (!covered.includes(true)) return [row];
      const area = (keep: boolean) =>
        row.polygons.reduce(
          (sum, p, i) => sum + (covered[i] === keep ? Math.abs(ringArea(p[0] ?? [])) : 0),
          0,
        );
      const mostlyCovered = area(true) > area(false);
      const remaining = row.polygons.filter(
        // Small islands of a replaced state would otherwise stay behind in its old colour.
        (polygon, i) => !covered[i] && !(mostlyCovered && inScope(polygon[0]?.[0] ?? [0, 0])),
      );
      return [
        { ...row, to: Math.min(row.to, start) },
        { ...row, from: Math.max(row.from, start), to: Math.min(row.to, end), polygons: remaining },
        { ...row, from: Math.max(row.from, end) },
      ].filter((r) => r.from < r.to && r.polygons.length > 0);
    });
    result = [...others, ...own];
  }
  return result;
}

/** About how much of a polygon fulfils a condition, measured on a grid of points. */
function share(polygon: Polygon, condition: (p: LonLat) => boolean): number {
  const [west, south, east, north] = bounds(polygon[0] ?? []);
  const steps = 14;
  let [inside, fulfilled] = [0, 0];
  for (let i = 0; i < steps; i++) {
    for (let j = 0; j < steps; j++) {
      const p: LonLat = [
        west + ((i + 0.5) / steps) * (east - west),
        south + ((j + 0.5) / steps) * (north - south),
      ];
      if (!pointInPolygon(p, polygon)) continue;
      inside++;
      if (condition(p)) fulfilled++;
    }
  }
  if (inside > 0) return fulfilled / inside;
  return condition(polygon[0]?.[0] ?? [0, 0]) ? 1 : 0;
}

function bounds(ring: Ring): [number, number, number, number] {
  let box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of ring)
    box = [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)];
  return box;
}
const inBounds = (p: LonLat, b: [number, number, number, number]) =>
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
  parts: { rings: number[][]; area: number }[],
  atlas: Atlas,
): TerritoriesMeta['entities'] {
  const { actors, territoryPalette: palette } = atlas.presentation;
  interface Draft {
    key: string;
    dataset: string;
    names: Map<string, { name: I18nText; wikidata?: string }>;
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
  for (const [id, draft] of [...drafts].sort((a, b) => b[1].weight - a[1].weight)) {
    const cost = palette.map((_, i) => ((hash(draft.key) + i * 7) % palette.length) * 0.01);
    for (const [other, shared] of neighbours.get(id) ?? []) {
      const color = chosen.get(other);
      if (color !== undefined) cost[color] = (cost[color] ?? 0) + 1 + shared;
    }
    chosen.set(id, cost.indexOf(Math.min(...cost)));
  }
  const priorities = new Map(atlas.datasets.map((d) => [d.id, d.priority]));
  return [...drafts].flatMap(([id, { key, dataset, names }]) =>
    [...names.values()].map((named) => ({
      ...named,
      key,
      dataset,
      priority: priorities.get(dataset) ?? 0,
      color: actors[key] ?? palette[chosen.get(id) ?? 0] ?? '#888888',
    })),
  );
}

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}
