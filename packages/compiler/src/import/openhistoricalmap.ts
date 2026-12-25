import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { I18nText, LonLat, Territory } from '@atlas/format';
import { difference, type Geom, intersection, union } from 'polyclip-ts';
import { z } from 'zod';
import { assembleRings, ringArea, toPolygons } from '../geo/rings.ts';
import { simplifyLine } from '../geo/simplify.ts';
import { request } from '../net.ts';
import { DATASETS_DIR } from '../paths.ts';

const ENDPOINT = 'https://overpass-api.openhistoricalmap.org/api/interpreter';
const AT_ONCE = 40;

/** import.json next to dataset.json says what to take over and how to name it. */
const Config = z.object({
  /** Takes over every country in this box. Without it only what is included below. */
  bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
  from: z.string(),
  to: z.string(),
  /** Relations of a lower level that act as states of their own on the map, or as parts of one. */
  include: z.array(z.number()),
  exclude: z.array(z.number()).default([]),
  /**
   * Some of the relations give their last day as the end, others the first day of what came
   * next. With this the beginning of a successor tells which of the two is meant.
   */
  lastDays: z.boolean().default(false),
  toleranceDegrees: z.number(),
  /** Places that can be seen from close by. Lines that lie inside of such a box keep more points. */
  fine: z
    .array(
      z.object({
        bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]),
        toleranceDegrees: z.number(),
        because: z.string(),
      }),
    )
    .default([]),
  /** Dates of single relations that the source has wrong or leaves open, by relation id. */
  dates: z
    .record(
      z.string(),
      z.object({ from: z.string().optional(), to: z.string().optional(), because: z.string() }),
    )
    .default({}),
  /** Relations whose shape was valid a second time, which the source has only for the first. */
  again: z
    .array(z.object({ id: z.number(), from: z.string(), to: z.string(), because: z.string() }))
    .default([]),
  /**
   * Areas the source has only as others, such as an occupation zone that has the shape of the
   * state founded there later. Relations are joined, cut to a box or a polygon file and kept off
   * others. The dates of all of them do not matter.
   */
  made: z
    .array(
      z.object({
        entity: z.object({ key: z.string(), de: z.string(), en: z.string() }),
        of: z.array(z.number()).min(1),
        within: z
          .union([z.tuple([z.number(), z.number(), z.number(), z.number()]), z.string()])
          .optional(),
        outside: z
          .union([z.tuple([z.number(), z.number(), z.number(), z.number()]), z.string()])
          .optional(),
        without: z.array(z.number()).default([]),
        from: z.string(),
        until: z.string(),
        source: z.string(),
        because: z.string(),
      }),
    )
    .default([]),
  /**
   * Relations that reach into neighbours, by relation id. They give way to them. A relation that is
   * `filled` loses the holes it came with, if those are from another year than the neighbour in them.
   */
  overlaps: z
    .record(
      z.string(),
      z.object({
        with: z.array(z.string()),
        filled: z.boolean().default(false),
        because: z.string(),
      }),
    )
    .default({}),
  /**
   * Areas that changed hands before the source says who got them, or that were occupied
   * while the source keeps showing the state as it was in law. The new owner gets the
   * shape the area had last: only the part `within` a box or a polygon file, and without
   * what others already hold by then. What lies outside `within` stays where it was.
   */
  handovers: z
    .array(
      z.object({
        area: z.string(),
        within: z
          .union([z.tuple([z.number(), z.number(), z.number(), z.number()]), z.string()])
          .optional(),
        without: z.array(z.string()).default([]),
        to: z.string(),
        name: z.object({ de: z.string(), en: z.string() }).optional(),
        from: z.string(),
        until: z.string(),
        source: z.string(),
      }),
    )
    .default([]),
  /** Areas that belonged to another state for a while, by their English name. Their shape stays. */
  under: z
    .array(
      z.object({
        areas: z.array(z.string()),
        entity: z.string(),
        name: z.object({ de: z.string(), en: z.string() }).optional(),
        from: z.string(),
        until: z.string(),
        source: z.string(),
      }),
    )
    .default([]),
  /** By Wikidata id, relation id or name, whichever is found first. */
  entities: z.record(z.string(), z.object({ key: z.string(), de: z.string(), en: z.string() })),
});

interface Relation {
  type: 'relation';
  id: number;
  tags: Record<string, string>;
  members: { type: string; ref: number; role: string; geometry?: { lat: number; lon: number }[] }[];
}

/**
 * Takes a snapshot of country borders from OpenHistoricalMap (CC0). The result is
 * committed, because the live database changes and builds have to be repeatable.
 */
export async function importOpenHistoricalMap(dataset: string): Promise<string> {
  const folder = path.join(DATASETS_DIR, dataset);
  const config = Config.parse(JSON.parse(await readFile(path.join(folder, 'import.json'), 'utf8')));
  const alive = `(if: t["start_date"] < "${config.to}" && (!is_tag("end_date") || t["end_date"] > "${config.from}"))`;
  const countries = config.bbox
    ? `relation["boundary"="administrative"]["admin_level"="2"](${around(config.bbox)})${alive};`
    : '';
  const ask = async (query: string) => {
    const body = new URLSearchParams({ data: `[out:json][timeout:170];${query}` });
    const answer = await (await request(ENDPOINT, { method: 'POST', body })).json();
    return (answer as { elements: Relation[] }).elements;
  };
  const found = await ask(`(${countries} relation(id:${config.include.join(',')}););out ids;`);
  // The outlines of all countries over some decades are more than fits into one answer.
  const ids = found.map(({ id }) => id).filter((id) => !config.exclude.includes(id));
  const elements: Relation[] = [];
  for (let i = 0; i < ids.length; i += AT_ONCE)
    elements.push(...(await ask(`relation(id:${ids.slice(i, i + AT_ONCE).join(',')});out geom;`)));

  const lines = new Map<number, LonLat[]>();
  const features: GeoJSON.Feature<GeoJSON.MultiPolygon, Territory>[] = [];
  const problems: string[] = [];
  const starts = new Set(elements.map((e) => config.dates[e.id]?.from ?? e.tags.start_date));
  for (const { id, tags, members } of elements) {
    const label = `${tags['name:en'] ?? tags.name} (${id})`;
    const entity =
      config.entities[tags.wikidata ?? ''] ??
      config.entities[String(id)] ??
      config.entities[tags.name ?? ''];
    if (!entity) {
      problems.push(`${label}: no entry for ${tags.wikidata ?? id} in import.json, skipped`);
      continue;
    }
    if (tags.license && !/^(CC0|PD)/i.test(tags.license)) {
      problems.push(`${label}: licence ${tags.license} is not CC0, skipped`);
      continue;
    }
    // Neighbours share ways, so simplifying each way once keeps borders watertight.
    const linesOf = (role: string) =>
      members
        .filter((m) => m.type === 'way' && m.geometry && (m.role || 'outer') === role)
        .map((m) => {
          const known = lines.get(m.ref);
          if (known) return known;
          const raw = (m.geometry ?? []).map(({ lon, lat }): LonLat => [round(lon), round(lat)]);
          const line = simplifyLine(raw, toleranceFor(raw, config));
          lines.set(m.ref, line);
          return line;
        });
    const outer = assembleRings(linesOf('outer'));
    const inner = assembleRings(linesOf('inner'));
    if (outer.open + inner.open > 0)
      problems.push(`${label}: ${outer.open + inner.open} open lines`);
    // Skerries far below the resolution of the map only cost bandwidth.
    const visible = outer.rings.filter((ring) => Math.abs(ringArea(ring)) > 1e-4);
    const polygons = toPolygons(visible.length > 0 ? visible : outer.rings, inner.rings);
    const name: I18nText = { de: entity.de, en: entity.en };
    const end = config.lastDays ? endOf(tags.end_date, starts) : tags.end_date;
    features.push({
      type: 'Feature',
      properties: {
        entity: entity.key,
        name,
        from: config.dates[id]?.from ?? tags.start_date ?? config.from,
        to: config.dates[id]?.to ?? end ?? null,
        ...(tags.wikidata ? { wikidata: tags.wikidata } : {}),
        source: `https://www.openhistoricalmap.org/relation/${id}`,
      },
      geometry: { type: 'MultiPolygon', coordinates: polygons },
    });
  }
  const outlines = new Map<string, Geom>();
  const files = [
    ...config.handovers.map(({ within }) => within),
    ...config.made.flatMap(({ within, outside }) => [within, outside]),
  ];
  for (const file of new Set(files)) {
    if (typeof file !== 'string') continue;
    const { geometry } = JSON.parse(await readFile(path.join(folder, file), 'utf8'));
    outlines.set(file, geometry.coordinates);
  }
  features.push(...repeat(features, config.again), ...make(features, config.made, outlines));
  for (const [id, { with: neighbours, filled }] of Object.entries(config.overlaps))
    giveWay(features, id, neighbours, filled);
  const result = change(handOver(features, config.handovers, outlines), config.under).filter(
    (f) => f.properties.from < config.to,
  );
  result.sort((a, b) =>
    `${a.properties.entity} ${a.properties.from}`.localeCompare(
      `${b.properties.entity} ${b.properties.from}`,
    ),
  );
  const text = result.map((f) => JSON.stringify(f)).join(',\n');
  await writeFile(
    path.join(folder, 'borders.geojson'),
    `{"type":"FeatureCollection","features":[\n${text}\n]}\n`,
  );
  const points = [...lines.values()].reduce((n, l) => n + l.length, 0);
  return [`${result.length} territories, ${lines.size} lines, ${points} points`, ...problems].join(
    '\n  ',
  );
}

type Shape = GeoJSON.Feature<GeoJSON.MultiPolygon, Territory>;

/** How far a line may stray from its source. A border is drawn once, so both sides agree. */
export function toleranceFor(
  line: LonLat[],
  { fine, toleranceDegrees }: Pick<z.infer<typeof Config>, 'fine' | 'toleranceDegrees'>,
): number {
  const place = fine.find(({ bbox: [west, south, east, north] }) =>
    line.every(([x, y]) => x >= west && x <= east && y >= south && y <= north),
  );
  return place?.toleranceDegrees ?? toleranceDegrees;
}

const around = ([west, south, east, north]: [number, number, number, number]) =>
  `${south},${west},${north},${east}`;

/** Shapes that return, such as a border that a treaty restores after a war. */
export function repeat(features: Shape[], orders: z.infer<typeof Config>['again']): Shape[] {
  return orders.map(({ id, from, to }) => {
    const first = features.find((f) => f.properties.source?.endsWith(`/${id}`));
    if (!first) throw new Error(`There is no ${id} to repeat`);
    return { ...first, properties: { ...first.properties, from, to } };
  });
}

/** Puts areas together from shapes that the source has under other names. */
export function make(
  features: Shape[],
  orders: z.infer<typeof Config>['made'],
  outlines: ReadonlyMap<string, Geom> = new Map(),
): Shape[] {
  const shapeOf = (id: number) => {
    const found = features.find((f) => f.properties.source?.endsWith(`/${id}`));
    if (!found) throw new Error(`There is no ${id} to put together`);
    return found.geometry.coordinates as Geom;
  };
  return orders.map(({ entity, of, within, outside, without, from, until, source }) => {
    const [first, ...rest] = of.map(shapeOf);
    let made = union(first as Geom, ...rest);
    if (within) made = intersection(made, outlineOf(within, outlines));
    if (outside) made = difference(made, outlineOf(outside, outlines));
    for (const id of without) made = difference(made, shapeOf(id));
    const { key, de, en } = entity;
    return {
      type: 'Feature',
      properties: { entity: key, name: { de, en }, from, to: until, source },
      geometry: shape(made),
    };
  });
}

/** The day after, if something begins then and nothing on the day itself. */
export function endOf(
  end: string | undefined,
  starts: ReadonlySet<string | undefined>,
): string | undefined {
  if (!end || !/^\d{4}-\d{2}-\d{2}$/.test(end) || starts.has(end)) return end;
  const next = new Date(Date.parse(end) + 86_400_000).toISOString().slice(0, 10);
  return starts.has(next) ? next : end;
}

/** Lets areas belong to another state for a while. The shape stays, the name too if no other is given. */
export function change(features: Shape[], orders: z.infer<typeof Config>['under']): Shape[] {
  let result = features;
  for (const { areas, entity, name, from, until, source } of orders) {
    for (const area of areas) {
      let found = false;
      result = result.flatMap((f): Shape[] => {
        const { properties: p } = f;
        if (p.name.en !== area || p.from >= until || (p.to !== null && p.to <= from)) return [f];
        found = true;
        const during = {
          ...p,
          entity,
          name: name ?? p.name,
          source,
          from: [p.from, from].sort().at(-1) ?? from,
          to: p.to !== null && p.to < until ? p.to : until,
        };
        return [
          { ...f, properties: { ...p, to: from } },
          { ...f, properties: during },
          { ...f, properties: { ...p, from: until } },
        ].filter(({ properties: q }) => q.to === null || q.from < q.to);
      });
      if (!found) throw new Error(`There is no ${area} on ${from}`);
    }
  }
  return result;
}

/**
 * Cuts a relation back to where its neighbours begin. Whenever one of them changes, the
 * relation gets a new shape from that day on.
 */
export function giveWay(features: Shape[], id: string, neighbours: string[], filled = false): void {
  const own = features.find((f) => f.properties.source?.endsWith(`/${id}`));
  if (!own) throw new Error(`There is no ${id} to give way`);
  const { from, to } = own.properties;
  const others = features.filter(
    ({ properties: p }) =>
      p.entity !== own.properties.entity &&
      neighbours.includes(p.entity) &&
      (to === null || p.from < to) &&
      (p.to === null || p.to > from),
  );
  for (const neighbour of neighbours)
    if (!others.some((f) => f.properties.entity === neighbour))
      throw new Error(`${id} has no neighbour ${neighbour}`);

  const days = others.flatMap(({ properties: p }) => [p.from, p.to]);
  const turns = [...new Set([from, ...days.filter((d) => d !== null && d > from)])]
    .filter((d): d is string => d !== null && (to === null || d < to))
    .sort();
  const { coordinates } = own.geometry;
  const whole = (filled ? coordinates.map((rings) => rings.slice(0, 1)) : coordinates) as Geom;
  const slices = turns.map((day, i): Shape => {
    const alive = others.filter(
      ({ properties: p }) => p.from <= day && (p.to === null || p.to > day),
    );
    let rest = whole;
    for (const other of alive) rest = difference(rest, other.geometry.coordinates as Geom);
    const properties = { ...own.properties, from: day, to: turns[i + 1] ?? to };
    return { ...own, properties, geometry: shape(rest) };
  });
  // A neighbour that changed far away leaves the shape as it was.
  const different: Shape[] = [];
  for (const slice of slices) {
    const last = different.at(-1);
    if (last && JSON.stringify(last.geometry) === JSON.stringify(slice.geometry))
      last.properties.to = slice.properties.to;
    else different.push(slice);
  }
  features.splice(features.indexOf(own), 1, ...different);
}

/** Works through the handovers in order, so that a later one sees the result of those before. */
export function handOver(
  features: Shape[],
  handovers: z.infer<typeof Config>['handovers'],
  outlines: ReadonlyMap<string, Geom> = new Map(),
): Shape[] {
  const result = [...features];
  for (const { area, within, without, to, name, from, until, source } of handovers) {
    const during = (entity: string) =>
      result.find(
        ({ properties: p }) =>
          p.entity === entity && p.from <= from && (p.to === null || p.to > from),
      );
    const last = result
      .filter(({ properties: p }) => p.entity === area && p.from <= from)
      .sort((a, b) => a.properties.from.localeCompare(b.properties.from))
      .at(-1);
    const owner = during(to);
    const others = without.map(during);
    if (!last || !owner || others.includes(undefined) || (last.properties.to ?? from) < from)
      throw new Error(`Cannot hand over ${area} to ${to} on ${from}`);

    const whole = last.geometry.coordinates as Geom;
    const outline = within && outlineOf(within, outlines);
    let given = outline ? intersection(whole, outline) : whole;
    for (const other of others) given = difference(given, other?.geometry.coordinates as Geom);

    const { properties } = last;
    if (properties.to === null || properties.to > until)
      result.push({ ...last, properties: { ...properties, from: until } });
    // Until then only what lies outside stays as it was.
    if (outline && properties.to !== from) {
      const rest = shape(difference(whole, outline));
      if (rest.coordinates.length > 0)
        result.push({ ...last, properties: { ...properties, from, to: until }, geometry: rest });
    }
    if (properties.from === from) result.splice(result.indexOf(last), 1);
    else result[result.indexOf(last)] = { ...last, properties: { ...properties, to: from } };
    result.push({
      type: 'Feature',
      properties: { ...owner.properties, ...(name ? { name } : {}), from, to: until, source },
      geometry: shape(given),
    });
  }
  return result;
}

function outlineOf(
  place: string | [number, number, number, number],
  outlines: ReadonlyMap<string, Geom>,
): Geom {
  const outline = typeof place === 'string' ? outlines.get(place) : box(place);
  if (!outline) throw new Error(`${place} is missing`);
  return outline;
}

const box = ([w, s, e, n]: [number, number, number, number]): Geom => [
  [
    [w, s],
    [e, s],
    [e, n],
    [w, n],
    [w, s],
  ],
];

/** Cutting leaves slivers along lines that were simplified differently; nobody lives there. */
function shape(polygons: Geom): GeoJSON.MultiPolygon {
  const coordinates = (polygons as LonLat[][][])
    .filter((p) => Math.abs(ringArea(p[0] ?? [])) > 1e-3)
    .map((p) => p.map((ring) => ring.map(([x, y]): LonLat => [round(x), round(y)])));
  return { type: 'MultiPolygon', coordinates };
}

const round = (n: number) => Math.round(n * 1e4) / 1e4;
