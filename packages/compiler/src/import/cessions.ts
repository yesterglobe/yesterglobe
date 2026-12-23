import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { I18nText, LonLat, Territory } from '@atlas/format';
import { difference, type Geom, intersection, union } from 'polyclip-ts';
import { topology } from 'topojson-server';
import { z } from 'zod';
import { bounds, overlap, type Polygon, ringArea, ringsOf } from '../geo/rings.ts';
import { simplifyLine } from '../geo/simplify.ts';
import { download } from '../net.ts';
import { DATASETS_DIR } from '../paths.ts';

/**
 * Reads the lands that Indigenous peoples gave up to the United States, treaty by treaty.
 * Charles Royce drew them in 1899, the US Forest Service put them into one file.
 */
const Config = z.strictObject({
  url: z.url(),
  sha256: z.string(),
  /** The source does not say since when a people lived somewhere. */
  from: z.string(),
  toleranceDegrees: z.number(),
  /** The people behind each spelling of the source. The first ones listed are named first. */
  peoples: z.record(
    z.string(),
    z.strictObject({
      de: z.string(),
      en: z.string(),
      names: z.array(z.string()),
      /** Names that mean this people only next to one of those listed, and otherwise another. */
      beside: z.record(z.string(), z.array(z.string())).optional(),
    }),
  ),
  /** Lands with a wrong people in the source, by their number. */
  instead: z
    .record(z.string(), z.strictObject({ peoples: z.array(z.string()), because: z.string() }))
    .default({}),
});
type Peoples = z.infer<typeof Config>['peoples'];

export interface Land {
  peoples: string[];
  /** Days of all treaties and orders about this land. */
  days: string[];
  source?: string;
  polygons: Polygon[];
}

export async function importCessions(dataset: string): Promise<string> {
  const folder = path.join(DATASETS_DIR, dataset);
  const config = Config.parse(JSON.parse(await readFile(path.join(folder, 'import.json'), 'utf8')));
  const file = await download(config.url, config.sha256);
  const { features } = JSON.parse(await readFile(file, 'utf8')) as GeoJSON.FeatureCollection<
    GeoJSON.Polygon | GeoJSON.MultiPolygon
  >;

  const problems: string[] = [];
  const lands: Land[] = [];
  for (const { properties, geometry } of features) {
    const get = (field: string): string | null =>
      Object.entries(properties ?? {}).find(([key]) => key.endsWith(`Table${field}`))?.[1] ?? null;
    const number = get('cessnum');
    const named = get('schdtrb');
    const dated = [1, 2, 3, 4, 5]
      .map((i) => ({
        day: get(`cessdate${i}`)?.slice(0, 10) ?? '',
        source: get(`date${i}link_kappler_treaty`) ?? get(`date${i}link_royce_schedule`),
      }))
      .filter(({ day }) => day !== '')
      .sort((a, b) => a.day.localeCompare(b.day));
    if (!number || !named || dated.length === 0) {
      problems.push(`land ${number ?? 'without a number'}: no people or no date, skipped`);
      continue;
    }
    const names = named.split(';').map((name) => name.replace(/\s+/g, ' ').trim());
    const { peoples, unknown } = peoplesOf(names, config.peoples);
    for (const name of unknown) problems.push(`land ${number}: nobody is called ${name}`);
    const source = dated.at(-1)?.source;
    lands.push({
      peoples: config.instead[number]?.peoples ?? peoples,
      days: dated.map(({ day }) => day),
      ...(source ? { source } : {}),
      polygons: (geometry.type === 'Polygon'
        ? [geometry.coordinates]
        : geometry.coordinates) as Polygon[],
    });
  }

  const drawn = simplify(lands, config.toleranceDegrees);
  const result = succeed(drawn, config.from).map(({ land, from, to }) => {
    const { peoples, source, polygons } = land;
    const properties: Territory = {
      entity: `people:${peoples.join('+')}`,
      name: together(peoples, config.peoples),
      from,
      to,
      ...(source ? { source } : {}),
    };
    const geometry = { type: 'MultiPolygon', coordinates: polygons };
    return { type: 'Feature', properties, geometry };
  });
  const text = result.map((f) => JSON.stringify(f)).join(',\n');
  await writeFile(
    path.join(folder, 'lands.geojson'),
    `{"type":"FeatureCollection","features":[\n${text}\n]}\n`,
  );
  const points = drawn.flatMap((l) => l.polygons.flat()).reduce((n, ring) => n + ring.length, 0);
  return [`${result.length} lands, ${points} points`, ...problems].join('\n  ');
}

/** Keys of the peoples a treaty names, in the order of the list. Some names stand for several. */
export function peoplesOf(names: string[], peoples: Peoples) {
  const found = new Set<string>();
  const unknown = names.filter((name) => {
    const keys = (fits: (people: Peoples[string]) => boolean | undefined) =>
      Object.keys(peoples).filter((key) => peoples[key] && fits(peoples[key]));
    const special = keys((p) => p.beside?.[name]?.some((other) => names.includes(other)));
    const meant = special.length > 0 ? special : keys((p) => p.names.includes(name));
    for (const key of meant) found.add(key);
    return meant.length === 0;
  });
  return { peoples: Object.keys(peoples).filter((key) => found.has(key)), unknown };
}

/** Up to four peoples by name. More would not fit on the map, but nobody is kept quiet. */
export function together(keys: string[], peoples: Peoples): I18nText {
  const list = (locale: 'de' | 'en') => {
    const names = keys.map((key) => peoples[key]?.[locale] ?? key);
    if (names.length > 4)
      names.splice(3, names.length, `${names.length - 3} ${locale === 'de' ? 'weitere' : 'more'}`);
    const last = names.pop() ?? '';
    return names.length > 0
      ? `${names.join(', ')} ${locale === 'de' ? 'und' : 'and'} ${last}`
      : last;
  };
  return { de: list('de'), en: list('en') };
}

/**
 * A land belongs to its people until the last treaty about it. Where the same ground was given
 * up several times, the peoples followed each other: one had to leave, and the government
 * moved another there. So the shape of the later one is cut, and each piece begins when it
 * became free, or with the first treaty that promised it.
 */
export function succeed(lands: Land[], start: string): { land: Land; from: string; to: string }[] {
  const all = lands
    .map((land) => ({
      land,
      to: land.days.at(-1) ?? start,
      box: land.polygons.map((p) => bounds(p[0] ?? [])),
      /** The government had moved this people here. */
      guest: false,
    }))
    .sort((a, b) => a.to.localeCompare(b.to));
  return all.flatMap((own, i) => {
    const { land, to, box } = own;
    const before = all
      .slice(0, i)
      .filter((other) => other.to < to && other.box.some((a) => box.some((b) => overlap(a, b))))
      .reverse();
    const pieces: { from: string; polygons: Polygon[] }[] = [];
    let rest = land.polygons;
    let native = false;
    for (const other of before) {
      const shared = visible(intersection(rest as Geom, other.land.polygons as Geom));
      if (areaOf(shared) < 0.02 * areaOf(land.polygons)) continue;
      pieces.push({ from: other.to, polygons: shared });
      rest = visible(difference(rest as Geom, other.land.polygons as Geom));
      const same = other.land.peoples.some((people) => land.peoples.includes(people));
      // Nobody was moved to a place and away from it again so quickly. Both had lived there.
      if (yearsBetween(other.to, to) < 2 || (same && !other.guest)) native = true;
    }
    const first = pieces.at(-1);
    own.guest = !native && areaOf(rest) < 0.5 * areaOf(land.polygons);
    // Whoever was moved here did not live on the small rest before either.
    if (own.guest && first) first.polygons = visible(union(first.polygons as Geom, rest as Geom));
    else pieces.push({ from: start, polygons: rest });
    const [promised = start] = land.days;
    return pieces.flatMap(({ from: free, polygons }) => {
      const from = free > start && land.days.length > 1 && promised > free ? promised : free;
      return from < to && polygons.length > 0 ? [{ land: { ...land, polygons }, from, to }] : [];
    });
  });
}

const yearsBetween = (a: string, b: string) =>
  (Date.parse(b) - Date.parse(a)) / (365.25 * 24 * 3600 * 1000);

const areaOf = (polygons: Polygon[]) =>
  polygons.reduce(
    (n, p) => n + p.reduce((m, r, i) => m + (i ? -1 : 1) * Math.abs(ringArea(r)), 0),
    0,
  );

/** Without the splinters that are left where two lines do not meet exactly. */
const visible = (shape: Geom): Polygon[] =>
  (shape as Polygon[])
    .map((polygon) => polygon.filter((ring) => Math.abs(ringArea(ring)) > SMALLEST))
    .filter((polygon) => polygon.length > 0)
    .map((polygon) => polygon.map((ring) => ring.map(([x, y]): LonLat => [round(x), round(y)])));

/** In square degrees, a tenth of a county. */
const SMALLEST = 1e-3;
const round = (n: number) => Math.round(n * 1e4) / 1e4;

/** Simplifies each line once for the lands on both of its sides, so that no gap opens. */
function simplify(lands: Land[], tolerance: number): Land[] {
  const geometries = lands.map(({ polygons }) => ({
    type: 'MultiPolygon' as const,
    coordinates: polygons.map((p) => p.map((r) => r.map(([x, y]): LonLat => [round(x), round(y)]))),
  }));
  const { arcs, objects } = topology({
    all: { type: 'GeometryCollection', geometries } as GeoJSON.GeometryCollection,
  });
  const lines = (arcs as LonLat[][]).map((arc) => simplifyLine(arc, tolerance));
  const drawn = (objects.all as unknown as { geometries: { arcs: number[][][] }[] }).geometries;
  return lands.map((land, i) => ({
    ...land,
    polygons: (drawn[i]?.arcs ?? [])
      .map((rings) => ringsOf(rings, lines).filter((r) => Math.abs(ringArea(r)) > SMALLEST))
      .filter((polygon) => polygon.length > 0),
  }));
}
