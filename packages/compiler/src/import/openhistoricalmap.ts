import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { I18nText, LonLat, Territory } from '@atlas/format';
import { difference, type Geom } from 'polyclip-ts';
import { z } from 'zod';
import { assembleRings, ringArea, toPolygons } from '../geo/rings.ts';
import { simplifyLine } from '../geo/simplify.ts';
import { request } from '../net.ts';
import { DATASETS_DIR } from '../paths.ts';

const ENDPOINT = 'https://overpass-api.openhistoricalmap.org/api/interpreter';

/** import.json next to dataset.json says what to take over and how to name it. */
const Config = z.object({
  bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  from: z.string(),
  to: z.string(),
  /** Relations of a lower level that act as states of their own on the map. */
  include: z.array(z.number()),
  exclude: z.array(z.number()),
  toleranceDegrees: z.number(),
  /**
   * Areas that changed hands before the source says who got them. The new owner gets
   * the shape the area had last, without what others already hold by then.
   */
  handovers: z
    .array(
      z.object({
        area: z.string(),
        without: z.array(z.string()).default([]),
        to: z.string(),
        name: z.object({ de: z.string(), en: z.string() }).optional(),
        from: z.string(),
        until: z.string(),
        source: z.string(),
      }),
    )
    .default([]),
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
  const [west, south, east, north] = config.bbox;
  const box = `${south},${west},${north},${east}`;
  const alive = `(if: t["start_date"] < "${config.to}" && (!is_tag("end_date") || t["end_date"] > "${config.from}"))`;
  const query = `[out:json][timeout:170];
    (relation["boundary"="administrative"]["admin_level"="2"](${box})${alive};
     relation(id:${config.include.join(',')}););
    out geom;`;
  const body = new URLSearchParams({ data: query });
  const { elements } = (await (await request(ENDPOINT, { method: 'POST', body })).json()) as {
    elements: Relation[];
  };

  const lines = new Map<number, LonLat[]>();
  const features: GeoJSON.Feature<GeoJSON.MultiPolygon, Territory>[] = [];
  const problems: string[] = [];
  for (const { id, tags, members } of elements) {
    const label = `${tags['name:en'] ?? tags.name} (${id})`;
    if (config.exclude.includes(id)) continue;
    const entity = config.entities[tags.wikidata ?? ''] ?? config.entities[String(id)];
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
          const line = simplifyLine(raw, config.toleranceDegrees);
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
    features.push({
      type: 'Feature',
      properties: {
        entity: entity.key,
        name,
        from: tags.start_date ?? config.from,
        to: tags.end_date ?? null,
        ...(tags.wikidata ? { wikidata: tags.wikidata } : {}),
        source: `https://www.openhistoricalmap.org/relation/${id}`,
      },
      geometry: { type: 'MultiPolygon', coordinates: polygons },
    });
  }
  features.push(...handOver(features, config.handovers));
  features.sort((a, b) =>
    `${a.properties.entity} ${a.properties.from}`.localeCompare(
      `${b.properties.entity} ${b.properties.from}`,
    ),
  );
  const text = features.map((f) => JSON.stringify(f)).join(',\n');
  await writeFile(
    path.join(folder, 'borders.geojson'),
    `{"type":"FeatureCollection","features":[\n${text}\n]}\n`,
  );
  const points = [...lines.values()].reduce((n, l) => n + l.length, 0);
  return [
    `${features.length} territories, ${lines.size} lines, ${points} points`,
    ...problems,
  ].join('\n  ');
}

type Shape = GeoJSON.Feature<GeoJSON.MultiPolygon, Territory>;

export function handOver(
  features: Shape[],
  handovers: z.infer<typeof Config>['handovers'],
): Shape[] {
  return handovers.map(({ area, without, to, name, from, until, source }) => {
    const during = (entity: string) =>
      features.find(
        ({ properties: p }) =>
          p.entity === entity && p.from <= from && (p.to === null || (p.to ?? '') > from),
      );
    const last = features.find(({ properties: p }) => p.entity === area && p.to === from);
    const owner = during(to);
    const others = without.map(during);
    if (!last || !owner || others.includes(undefined))
      throw new Error(`Cannot hand over ${area} to ${to} on ${from}`);
    let polygons = last.geometry.coordinates as Geom;
    for (const other of others)
      polygons = difference(polygons, other?.geometry.coordinates as Geom);
    const visible = (polygons as LonLat[][][]).filter((p) => Math.abs(ringArea(p[0] ?? [])) > 1e-3);
    return {
      ...last,
      properties: { ...owner.properties, ...(name ? { name } : {}), from, to: until, source },
      geometry: { type: 'MultiPolygon', coordinates: visible },
    };
  });
}

const round = (n: number) => Math.round(n * 1e4) / 1e4;
