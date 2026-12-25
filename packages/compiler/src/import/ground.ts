import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { GROUND, type LonLat } from '@atlas/format';
import { z } from 'zod';
import { type Polygon, ringArea, samePoint } from '../geo/rings.ts';
import { simplifyLine } from '../geo/simplify.ts';
import { request } from '../net.ts';
import { DATASETS_DIR } from '../paths.ts';

/** Which layers of an official map service become the ground of a scene. */
const Config = z.strictObject({
  $schema: z.string().optional(),
  layers: z.array(
    z.strictObject({
      what: z.enum(GROUND),
      service: z.url().describe('A Web Feature Service that answers in GeoJSON.'),
      type: z.string(),
      filter: z.string().optional(),
      /** Lines with the same value of this property belong together. */
      join: z.string().optional(),
      toleranceDegrees: z.number(),
      /** Areas and lines below this size are left out, in square degrees or degrees. */
      smallest: z.number().default(0),
      from: z.string().optional(),
      leaves: z.string().optional(),
      to: z.string().optional(),
      because: z.string().optional(),
    }),
  ),
});

type Shape = GeoJSON.LineString | GeoJSON.MultiLineString | GeoJSON.Polygon | GeoJSON.MultiPolygon;

/** Takes a snapshot of streets, water or walls, so that a build needs no other server. */
export async function importGround(dataset: string): Promise<string> {
  const folder = path.join(DATASETS_DIR, dataset);
  const config = Config.parse(JSON.parse(await readFile(path.join(folder, 'import.json'), 'utf8')));
  const report: string[] = [];
  const features: GeoJSON.Feature[] = [];
  for (const layer of config.layers) {
    const { what, from, leaves, to, join, toleranceDegrees, smallest } = layer;
    const query = new URLSearchParams({
      service: 'WFS',
      version: '2.0.0',
      request: 'GetFeature',
      typeNames: layer.type,
      outputFormat: 'application/json',
      srsName: 'EPSG:4326',
      ...(layer.filter ? { cql_filter: layer.filter } : {}),
    });
    const found = (await (await request(`${layer.service}?${query}`)).json()) as {
      features: GeoJSON.Feature<Shape, Record<string, string>>[];
    };
    const lines = new Map<string, LonLat[][]>();
    const polygons: Polygon[] = [];
    for (const { geometry, properties } of found.features) {
      const name = join ? (properties[join] ?? '') : '';
      if (geometry.type === 'LineString' || geometry.type === 'MultiLineString') {
        const all = geometry.type === 'LineString' ? [geometry.coordinates] : geometry.coordinates;
        lines.set(name, [...(lines.get(name) ?? []), ...all.map((line) => line.map(near))]);
      } else if (geometry.type === 'Polygon') polygons.push(rings(geometry.coordinates));
      else if (geometry.type === 'MultiPolygon') polygons.push(...geometry.coordinates.map(rings));
    }
    const drawn = [...lines.values()]
      .flatMap(joinLines)
      .map((line) => simplifyLine(line, toleranceDegrees))
      .filter((line) => line.length > 1 && lengthOf(line) >= smallest);
    const filled = polygons
      .map((polygon) => polygon.map((ring) => simplifyLine(ring, toleranceDegrees)))
      .map((polygon) => polygon.filter((ring) => ring.length > 3))
      .filter(([outer]) => outer && Math.abs(ringArea(outer)) >= smallest);
    const properties = {
      what,
      ...(from ? { from } : {}),
      ...(leaves ? { leaves } : {}),
      ...(to ? { to } : {}),
    };
    if (drawn.length > 0)
      features.push({
        type: 'Feature',
        properties,
        geometry: { type: 'MultiLineString', coordinates: drawn },
      });
    if (filled.length > 0)
      features.push({
        type: 'Feature',
        properties,
        geometry: { type: 'MultiPolygon', coordinates: filled },
      });
    const points = [...drawn, ...filled.flat()].reduce((n, line) => n + line.length, 0);
    report.push(`${what}: ${drawn.length + filled.length} shapes, ${points} points`);
  }
  const text = features.map((f) => JSON.stringify(f)).join(',\n');
  await writeFile(
    path.join(folder, 'ground.geojson'),
    `{"type":"FeatureCollection","features":[\n${text}\n]}\n`,
  );
  return report.join('\n  ');
}

/** About a metre. */
const near = ([x = 0, y = 0]: number[]): LonLat => [
  Math.round(x * 1e5) / 1e5,
  Math.round(y * 1e5) / 1e5,
];
const rings = (polygon: number[][][]): Polygon => polygon.map((ring) => ring.map(near));

function lengthOf(line: LonLat[]): number {
  let sum = 0;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1] as LonLat, line[i] as LonLat];
    sum += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return sum;
}

/** A street comes in pieces from crossing to crossing. Whole it needs fewer points. */
export function joinLines(pieces: LonLat[][]): LonLat[][] {
  const rest = pieces.filter((line) => line.length > 1);
  const whole: LonLat[][] = [];
  for (let line = rest.pop(); line; line = rest.pop()) {
    for (let grown = true; grown; ) {
      grown = false;
      for (const [i, other] of rest.entries()) {
        const joined = meet(line, other);
        if (!joined) continue;
        line = joined;
        rest.splice(i, 1);
        grown = true;
        break;
      }
    }
    whole.push(line);
  }
  return whole;
}

function meet(a: LonLat[], b: LonLat[]): LonLat[] | null {
  if (samePoint(a.at(-1), b[0])) return [...a, ...b.slice(1)];
  if (samePoint(a.at(-1), b.at(-1))) return [...a, ...b.toReversed().slice(1)];
  if (samePoint(a[0], b.at(-1))) return [...b, ...a.slice(1)];
  if (samePoint(a[0], b[0])) return [...b.toReversed(), ...a.slice(1)];
  return null;
}
