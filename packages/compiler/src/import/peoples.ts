import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseDate } from '@atlas/chronology';
import type { LonLat, Territory } from '@atlas/format';
import { type Geom, intersection } from 'polyclip-ts';
import { z } from 'zod';
import { cutPolygon } from '../geo/cut.ts';
import { type Box, type Polygon, ringArea, samePoint } from '../geo/rings.ts';
import { landsOf } from '../geo/sea.ts';
import { simplifyLine } from '../geo/simplify.ts';
import { download } from '../net.ts';
import { DATASETS_DIR } from '../paths.ts';

/** How far the ends of two edges may lie apart, in degrees. More is a mistake, not a gap in what we know. */
const GAP = 0.4;
/** How far a place may lie from its river. */
const BANK = 0.2;
/** The source cuts a river where it changes its name or crosses a lake. */
const JOINT = 0.05;
/** Smaller pieces of coast are rocks, in square degrees. */
const ROCK = 0.002;

const Point = z.tuple([z.number(), z.number()]);
const Said = {
  source: z.url(),
  locator: z.string(),
  /** What the source says about this edge, in our words. */
  says: z.string(),
};

/**
 * Nobody drew the borders of these peoples while they lived. Ancient authors describe them: from
 * this river to that range. So a land is written down as its edges, and every edge has a source.
 */
const Config = z.strictObject({
  rivers: z.strictObject({ url: z.url(), sha256: z.string() }),
  sea: z.strictObject({ url: z.url(), sha256: z.string() }),
  /** Only the coast in here is needed: west, south, east, north. */
  bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  toleranceDegrees: z.number(),
  edges: z.record(
    z.string(),
    z.union([
      /** The course of a river between two places. The source may have several names for it. */
      z.strictObject({ river: z.array(z.string()).min(1), from: Point, to: Point, ...Said }),
      /** A range of mountains, or a line between places the source names. */
      z.strictObject({ line: z.array(Point).min(2), ...Said }),
      /** A line out on the water. The coast is where the land ends. */
      z.strictObject({ sea: z.array(Point).min(2) }),
    ]),
  ),
  peoples: z.record(
    z.string(),
    z.strictObject({
      de: z.string(),
      en: z.string(),
      wikidata: z.string().optional(),
      held: z
        .array(
          z.strictObject({
            from: z.string(),
            /** The first day on which it is no longer theirs. The year of a conquest still counts. */
            to: z.string(),
            /** Edges in a row around the land. A minus in front walks along one backwards. */
            ring: z.array(z.string()).min(2),
            source: z.url(),
            locator: z.string(),
            /** Why the land begins and ends with these years. */
            because: z.string(),
          }),
        )
        .min(1),
    }),
  ),
  /** What is not certain, for whoever wants to change something here. */
  doubts: z.array(z.string()),
});
export type PeoplesConfig = z.infer<typeof Config>;

export async function importPeoples(dataset: string): Promise<string> {
  const folder = path.join(DATASETS_DIR, dataset);
  const config = Config.parse(JSON.parse(await readFile(path.join(folder, 'import.json'), 'utf8')));
  const read = async ({ url, sha256 }: { url: string; sha256: string }) =>
    JSON.parse(await readFile(await download(url, sha256), 'utf8')) as GeoJSON.FeatureCollection;
  const coast = coastIn(await read(config.sea), config.bbox);
  const { features, report } = drawPeoples(config, await read(config.rivers), coast);
  const lines = features.map((f) => `    ${JSON.stringify(f)}`).join(',\n');
  await writeFile(
    path.join(folder, 'lands.geojson'),
    `{\n  "type": "FeatureCollection",\n  "features": [\n${lines}\n  ]\n}\n`,
  );
  return report;
}

/** The lands in the box. */
export function coastIn(ocean: GeoJSON.FeatureCollection, box: Box): Polygon[] {
  return cropped(
    landsOf(ocean).map((ring) => [ring]),
    box,
  );
}

function cropped(polygons: Polygon[], [west, south, east, north]: Box): Polygon[] {
  const sides: [0 | 1, number, 0 | 1][] = [
    [0, west, 1],
    [0, east, 0],
    [1, south, 1],
    [1, north, 0],
  ];
  return sides.reduce<Polygon[]>(
    (rest, [axis, at, side]) => rest.flatMap((polygon) => cutPolygon(polygon, axis, at)[side]),
    polygons,
  );
}

type Feature = GeoJSON.Feature<GeoJSON.MultiPolygon, Territory>;

export function drawPeoples(
  {
    edges,
    peoples,
    toleranceDegrees,
  }: Pick<PeoplesConfig, 'edges' | 'peoples' | 'toleranceDegrees'>,
  rivers: GeoJSON.FeatureCollection,
  coast: Polygon[],
): { features: Feature[]; report: string } {
  // Neighbours walk along the same edge, so it is drawn only once and no gap opens between them.
  const drawn = new Map(
    Object.entries(edges).map(([key, edge]): [string, LonLat[]] => {
      if ('line' in edge) return [key, edge.line];
      if ('sea' in edge) return [key, edge.sea];
      const course = courseOf(rivers, edge.river, edge.from, edge.to);
      return [key, simplifyLine(course, toleranceDegrees)];
    }),
  );
  const used = new Set<string>();
  const features = Object.entries(peoples).flatMap(([people, { de, en, wikidata, held }]) =>
    held.map(({ from, to, ring, source }): Feature => {
      if (parseDate(to).earliest <= parseDate(from).earliest)
        throw new Error(`${people}: ${to} does not come after ${from}`);
      const outline = walk(people, ring, drawn);
      for (const step of ring) used.add(step.replace(/^-/, ''));
      // The rest of the continent would only slow this down.
      const lons = outline.map(([lon]) => lon);
      const lats = outline.map(([, lat]) => lat);
      const near = cropped(coast, [
        Math.min(...lons) - 1,
        Math.min(...lats) - 1,
        Math.max(...lons) + 1,
        Math.max(...lats) + 1,
      ]);
      const land = (intersection([outline] as Geom, near as Geom) as Polygon[])
        .filter(([outer = []]) => Math.abs(ringArea(outer)) > ROCK)
        .map((polygon) => polygon.map((r) => r.map(rounded)));
      if (land.length === 0) throw new Error(`${people}: nothing of it is land`);
      const properties: Territory = {
        entity: `people:${people}`,
        name: { de, en },
        from,
        to,
        ...(wikidata ? { wikidata } : {}),
        source,
      };
      return { type: 'Feature', properties, geometry: { type: 'MultiPolygon', coordinates: land } };
    }),
  );
  const idle = Object.keys(edges).filter((key) => !used.has(key));
  if (idle.length > 0) throw new Error(`Edges of no land: ${idle.join(', ')}`);
  return {
    features,
    report: `${Object.keys(peoples).length} peoples, ${features.length} lands, ${drawn.size} edges`,
  };
}

/** The outline of a land, edge by edge. */
function walk(people: string, steps: string[], drawn: Map<string, LonLat[]>): LonLat[] {
  const lines = steps.map((step) => {
    const line = drawn.get(step.replace(/^-/, ''));
    if (!line) throw new Error(`${people}: there is no edge ${step}`);
    return step.startsWith('-') ? [...line].reverse() : line;
  });
  for (const [i, line] of lines.entries()) {
    const next = (i + 1) % lines.length;
    const gap = distance(line.at(-1) as LonLat, lines[next]?.[0] as LonLat);
    if (gap > GAP)
      throw new Error(
        `${people}: ${steps[i]} ends ${gap.toFixed(2)} degrees away from where ${steps[next]} begins`,
      );
  }
  const outline = lines.flat();
  return [...outline, outline[0] as LonLat];
}

/** The way along a river from one place to another. */
export function courseOf(
  rivers: GeoJSON.FeatureCollection,
  names: string[],
  from: LonLat,
  to: LonLat,
): LonLat[] {
  const lines = rivers.features.flatMap(({ properties, geometry }) => {
    // Some pieces have no name in the source. They are asked for with an empty one.
    if (!names.includes(properties?.name ?? '')) return [];
    if (geometry?.type === 'LineString') return [geometry.coordinates as LonLat[]];
    return geometry?.type === 'MultiLineString' ? (geometry.coordinates as LonLat[][]) : [];
  });
  const places = lines.flat();
  if (places.length === 0) throw new Error(`There is no river ${names.join(', ')}`);
  const next = places.map((): [number, number][] => []);
  const link = (a: number, b: number) => {
    const way = distance(places[a] as LonLat, places[b] as LonLat);
    next[a]?.push([b, way]);
    next[b]?.push([a, way]);
  };
  let start = 0;
  for (const line of lines) {
    for (let i = 1; i < line.length; i++) link(start + i - 1, start + i);
    // Its two ends hold on to whatever other piece is near.
    for (const end of [start, start + line.length - 1]) {
      const [other, way] = nearest(
        places,
        places[end] as LonLat,
        (i) => i < start || i >= start + line.length,
      );
      if (other >= 0 && way < JOINT) link(end, other);
    }
    start += line.length;
  }

  const ends = [from, to].map((place) => {
    const [index, way] = nearest(places, place, () => true);
    if (way > BANK)
      throw new Error(`${place.join(', ')} lies ${way.toFixed(2)} degrees away from ${names[0]}`);
    return index;
  }) as [number, number];
  const course = shortest(next, ...ends);
  if (!course) throw new Error(`${names.join(', ')} is broken between ${from} and ${to}`);
  // Where two pieces meet, both have the point.
  return course
    .map((i) => rounded(places[i] as LonLat))
    .filter((point, i, all) => !samePoint(point, all[i - 1]));
}

function nearest(
  places: LonLat[],
  place: LonLat,
  counts: (index: number) => boolean,
): [index: number, distance: number] {
  let best: [number, number] = [-1, Number.POSITIVE_INFINITY];
  for (const [i, other] of places.entries()) {
    if (!counts(i)) continue;
    const way = distance(place, other);
    if (way < best[1]) best = [i, way];
  }
  return best;
}

/** Dijkstra. A river has a few hundred points, so a plain list will do. */
function shortest(next: [number, number][][], from: number, to: number): number[] | null {
  const ways = new Map([[from, 0]]);
  const before = new Map<number, number>();
  const done = new Set<number>();
  for (;;) {
    let here = -1;
    for (const [i, way] of ways)
      if (!done.has(i) && (here < 0 || way < (ways.get(here) ?? 0))) here = i;
    if (here < 0) return null;
    if (here === to) break;
    done.add(here);
    for (const [other, step] of next[here] ?? []) {
      const way = (ways.get(here) ?? 0) + step;
      if (way >= (ways.get(other) ?? Number.POSITIVE_INFINITY)) continue;
      ways.set(other, way);
      before.set(other, here);
    }
  }
  const course = [to];
  for (let i = before.get(to); i !== undefined; i = before.get(i)) course.unshift(i);
  return course;
}

/** In degrees of latitude, good enough for short ways. */
const distance = ([ax, ay]: LonLat, [bx, by]: LonLat): number =>
  Math.hypot((ax - bx) * Math.cos((((ay + by) / 2) * Math.PI) / 180), ay - by);
const rounded = ([lon, lat]: LonLat): LonLat => [Number(lon.toFixed(4)), Number(lat.toFixed(4))];
