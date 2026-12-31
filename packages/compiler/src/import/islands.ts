import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseDate } from '@atlas/chronology';
import type { LonLat, Territory } from '@atlas/format';
import { type Geom, intersection } from 'polyclip-ts';
import { z } from 'zod';
import { type Box, bounds, type Polygon, type Ring } from '../geo/rings.ts';
import { landsOf } from '../geo/sea.ts';
import { download } from '../net.ts';
import { DATASETS_DIR } from '../paths.ts';

/**
 * The borders of islands are their coasts, and those are known. What has to be written down is
 * only which islands belong together, and who held them from which day on.
 */
const Config = z.strictObject({
  url: z.url().describe('Natural Earth, the sea as one polygon. Every island is a hole in it.'),
  sha256: z.string(),
  holders: z.record(
    z.string(),
    z.strictObject({
      de: z.string(),
      en: z.string(),
      wikidata: z.string().optional(),
      /** The same state under an earlier or later name. */
      entity: z.string().optional(),
    }),
  ),
  islands: z.record(
    z.string(),
    z.strictObject({
      /** West, south, east, north. An island belongs to the group if its middle lies in one of them. */
      boxes: z.array(z.tuple([z.number(), z.number(), z.number(), z.number()])).min(1),
      /** Only the land inside this line, for an island that two share. */
      within: z
        .array(z.tuple([z.number(), z.number()]))
        .min(3)
        .optional(),
      held: z
        .array(
          z.strictObject({
            /** Until the next one begins. */
            from: z.string(),
            /** Null where nobody held it, or where another dataset knows better. */
            by: z.string().nullable(),
            source: z.url(),
            locator: z.string(),
            note: z.string().optional(),
          }),
        )
        .min(1),
    }),
  ),
});
export type IslandConfig = z.infer<typeof Config>;

export async function importIslands(dataset: string): Promise<string> {
  const folder = path.join(DATASETS_DIR, dataset);
  const config = Config.parse(JSON.parse(await readFile(path.join(folder, 'import.json'), 'utf8')));
  const file = await download(config.url, config.sha256);
  const lands = landsOf(JSON.parse(await readFile(file, 'utf8')));
  const { features, report } = drawIslands(config, lands);
  const lines = features.map((f) => `    ${JSON.stringify(f)}`).join(',\n');
  await writeFile(
    path.join(folder, 'borders.geojson'),
    `{\n  "type": "FeatureCollection",\n  "features": [\n${lines}\n  ]\n}\n`,
  );
  return report;
}

type Feature = GeoJSON.Feature<GeoJSON.MultiPolygon, Territory>;

export function drawIslands(
  { holders, islands }: Pick<IslandConfig, 'holders' | 'islands'>,
  lands: readonly Ring[],
): { features: Feature[]; report: string } {
  const placed = lands.map((ring) => ({ ring, middle: middleOf(bounds(ring)) }));
  const owners = new Map<Ring, string>();
  const shared = new Set<Ring>();
  const used = new Set<string>();
  const features = Object.entries(islands).flatMap(
    ([group, { boxes, within: line, held }]): Feature[] => {
      const own = placed.filter(({ middle }) => boxes.some((box) => within(middle, box)));
      const empty = boxes.find((box) => !placed.some(({ middle }) => within(middle, box)));
      if (empty) throw new Error(`${group}: there is no island in ${empty.join(', ')}`);
      for (const { ring, middle } of own) {
        const other = owners.get(ring);
        if (other && !(line && shared.has(ring)))
          throw new Error(`${middle.join(', ')} belongs to ${other} and to ${group}`);
        owners.set(ring, group);
        if (line) shared.add(ring);
      }
      const whole = own.map(({ ring }): Polygon => [ring]);
      const coordinates = (
        line ? (intersection([[...line, line[0]]] as Geom, whole as Geom) as Polygon[]) : whole
      ).map((polygon) => polygon.map((ring) => ring.map(rounded)));
      if (coordinates.length === 0) throw new Error(`${group}: nothing of it lies within its line`);
      return held.flatMap(({ from, by, source }, i): Feature[] => {
        const to = held[i + 1]?.from ?? null;
        if (to && parseDate(to).earliest <= parseDate(from).earliest)
          throw new Error(`${group}: ${to} does not come after ${from}`);
        if (by === null) return [];
        const holder = holders[by];
        if (!holder) throw new Error(`${group}: nobody is called ${by}`);
        used.add(by);
        const { de, en, wikidata, entity = by } = holder;
        const properties: Territory = {
          entity,
          name: { de, en },
          from,
          to,
          ...(wikidata ? { wikidata } : {}),
          source,
        };
        return [{ type: 'Feature', properties, geometry: { type: 'MultiPolygon', coordinates } }];
      });
    },
  );
  const idle = Object.keys(holders).filter((key) => !used.has(key));
  if (idle.length > 0) throw new Error(`Never held anything: ${idle.join(', ')}`);
  return {
    features,
    report: `${owners.size} islands in ${Object.keys(islands).length} groups, ${features.length} times`,
  };
}

const middleOf = ([west, south, east, north]: Box): LonLat => [
  Number(((west + east) / 2).toFixed(2)),
  Number(((south + north) / 2).toFixed(2)),
];
const within = ([x, y]: LonLat, [west, south, east, north]: Box) =>
  x >= west && x <= east && y >= south && y <= north;
const rounded = ([lon, lat]: LonLat): LonLat => [Number(lon.toFixed(4)), Number(lat.toFixed(4))];
