import { readFile } from 'node:fs/promises';
import type { LonLat } from '@atlas/format';
import polylabel from 'polylabel';
import { splitPolygon } from '../geo/cut.ts';
import { type Polygon, type Ring, ringArea } from '../geo/rings.ts';
import { landsOf } from '../geo/sea.ts';
import { download } from '../net.ts';

const BASE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson';

/** Only what does not change on a human time scale: seas, coasts, large rivers and lakes. */
const LAYERS = [
  { file: 'ne_50m_ocean', out: 'ocean-whole', digits: 2 },
  { file: 'ne_50m_ocean', out: 'ocean-low', digits: 2 },
  { file: 'ne_10m_ocean', out: 'ocean-high', digits: 3 },
  { file: 'ne_50m_coastline', out: 'coast-low', digits: 2 },
  { file: 'ne_10m_coastline', out: 'coast-high', digits: 3 },
  { file: 'ne_50m_lakes', out: 'lakes', digits: 3 },
  { file: 'ne_50m_rivers_lake_centerlines', out: 'rivers-low', digits: 2 },
  { file: 'ne_10m_rivers_lake_centerlines', out: 'rivers-high', digits: 3 },
  { file: 'ne_10m_geography_marine_polys', out: 'seas', digits: 1 },
] as const;

/**
 * The ocean is one polygon with thousands of islands. Cut at the edge of a map tile it gets lines that lie on each
 * other, and the browser then fills land with water. Small pieces do not have that problem. The printed maps of the
 * pages need it whole: they draw its outline, and with pieces there would be straight lines across the sea.
 */
const PIECE = 500;
const IN_PIECES: readonly string[] = ['ocean-low', 'ocean-high'];

export async function buildBasemap(): Promise<{ id: string; bytes: Uint8Array }[]> {
  return Promise.all(
    LAYERS.map(async ({ file, out, digits }) => {
      const text = await readFile(await download(`${BASE}/${file}.geojson`), 'utf8');
      const source = JSON.parse(text) as GeoJSON.FeatureCollection;
      const features = source.features.flatMap((feature) => {
        const p = feature.properties ?? {};
        const rank = p.scalerank ?? 0;
        if (out === 'seas') {
          const properties = { rank, de: p.name_de ?? p.name, en: p.name_en ?? p.name };
          return { type: 'Feature', properties, geometry: centre(feature.geometry) };
        }
        const geometry = trim(feature.geometry, digits);
        const parts = IN_PIECES.includes(out) ? pieces(geometry) : [geometry];
        return parts.map((part) => ({ type: 'Feature', properties: { rank }, geometry: part }));
      });
      const bytes = new TextEncoder().encode(
        JSON.stringify({ type: 'FeatureCollection', features }),
      );
      return { id: `basemap-${out}`, bytes };
    }),
  );
}

/** The outlines of all lands and islands, as fine as the map draws them. */
export async function readLands(): Promise<Ring[]> {
  const text = await readFile(await download(`${BASE}/ne_10m_ocean.geojson`), 'utf8');
  return landsOf(JSON.parse(text));
}

type Nested = number[] | Nested[];

/** Rounds coordinates and drops the duplicates that rounding creates. */
function trim(geometry: GeoJSON.Geometry, digits: number): GeoJSON.Geometry {
  if (geometry.type === 'GeometryCollection') return geometry;
  const factor = 10 ** digits;
  const visit = (value: Nested): Nested => {
    if (typeof value[0] === 'number')
      return (value as number[]).slice(0, 2).map((n) => Math.round(n * factor) / factor);
    const children = (value as Nested[]).map(visit);
    if (typeof children[0]?.[0] !== 'number') return children.filter((c) => c.length > 0);
    const line = (children as LonLat[]).filter(
      (p, i, all) => i === 0 || p[0] !== all[i - 1]?.[0] || p[1] !== all[i - 1]?.[1],
    );
    return line.length < 2 || (geometry.type.endsWith('Polygon') && line.length < 4) ? [] : line;
  };
  return { ...geometry, coordinates: visit(geometry.coordinates as Nested) } as GeoJSON.Geometry;
}

function pieces(geometry: GeoJSON.Geometry): GeoJSON.Polygon[] {
  return polygonsOf(geometry).flatMap((polygon) =>
    splitPolygon(polygon, PIECE).map((coordinates) => ({ type: 'Polygon' as const, coordinates })),
  );
}

function polygonsOf(geometry: GeoJSON.Geometry): Polygon[] {
  if (geometry.type === 'Polygon') return [geometry.coordinates as Polygon];
  if (geometry.type === 'MultiPolygon') return geometry.coordinates as Polygon[];
  throw new Error('Seas have to be polygons');
}

/** Seas are only labelled, so the innermost point of their largest part is all we need. */
function centre(geometry: GeoJSON.Geometry): GeoJSON.Point {
  const size = (p: Polygon) => Math.abs(ringArea(p[0] ?? []));
  const largest = polygonsOf(geometry).reduce((a, b) => (size(b) > size(a) ? b : a));
  const [lon = 0, lat = 0] = polylabel(largest as number[][][], 0.1);
  return { type: 'Point', coordinates: [Math.round(lon * 10) / 10, Math.round(lat * 10) / 10] };
}
