import type { LonLat } from '@atlas/format';
import { bounds, type Polygon, pointInRing, type Ring, ringArea } from './rings.ts';

/** Square kilometres. Fiji's largest island is one, New Caledonia is a land of its own. */
const LARGEST_ISLAND = 12_000;
/** So large that a small island next to it is only its edge. */
const MAINLAND = 20_000;
/** How far from a mainland an island lies in the open sea, in kilometres. */
const FAR = 100;
/** Old outlines are rough: how far beside the true coast the middle of an island may lie, in degrees. */
const ROUGH = 0.1;

const KM = 111.32;
const narrow = (lat: number) => Math.max(0.05, Math.cos((lat * Math.PI) / 180));
const cellOf = (lon: number, lat: number) => `${(Math.floor(lon) + 540) % 360} ${Math.floor(lat)}`;

/** Every land of the world, from a continent to a reef, is a hole in the sea or a notch in its edge. */
export function landsOf(ocean: GeoJSON.FeatureCollection): Ring[] {
  return ocean.features.flatMap(({ geometry }) => {
    if (geometry.type === 'Polygon') return landsIn(geometry.coordinates as Polygon);
    if (geometry.type !== 'MultiPolygon') return [];
    return (geometry.coordinates as Polygon[]).flatMap(landsIn);
  });
}

const landsIn = ([edge = [], ...holes]: Polygon): Ring[] => [...holes, ...notches(edge)];

/**
 * The sea is cut open along the 180th meridian. A land that lies across it, such as Eurasia or
 * Vanua Levu, is no hole there: the edge walks around each of its halves.
 */
function notches(edge: Ring): Ring[] {
  const lands: Ring[] = [];
  let left = -1;
  for (const [i, [lon]] of edge.entries()) {
    if (Math.abs(lon) !== 180) continue;
    const start = edge[left];
    // Two points of the meridian in a row, or the way along a pole from one side to the other.
    if (start && i - left > 1 && start[0] === lon) lands.push([...edge.slice(left, i + 1), start]);
    left = i;
  }
  return lands;
}

/**
 * Tells whether a place lies on a small island in the open sea. Such an island is too small to be
 * seen from far away, and nothing around it says whose it is.
 */
export function openSea(lands: readonly Ring[]): (place: LonLat) => boolean {
  const islands = new Map<string, Ring[]>();
  const coasts = new Map<string, LonLat[]>();
  for (const land of lands) {
    const size = squareKilometres(land);
    if (size >= MAINLAND) for (const point of land) push(coasts, cellOf(...point), point);
    if (size > LARGEST_ISLAND) continue;
    const [west, south, east, north] = bounds(land);
    for (let lon = Math.floor(west - ROUGH); lon <= east + ROUGH; lon++)
      for (let lat = Math.floor(south - ROUGH); lat <= north + ROUGH; lat++)
        push(islands, cellOf(lon, lat), land);
  }

  const onIsland = (place: LonLat) =>
    islands.get(cellOf(...place))?.some((land) => {
      const [west, south, east, north] = bounds(land);
      const [x, y] = place;
      const near = x > west - ROUGH && x < east + ROUGH && y > south - ROUGH && y < north + ROUGH;
      // Around a small island the box is close enough. Around a large one it holds other islands too.
      return near && (east - west < 0.5 || pointInRing(place, land));
    }) ?? false;

  const nearMainland = ([lon, lat]: LonLat) => {
    const width = Math.ceil(FAR / KM / narrow(lat));
    for (let dx = -width; dx <= width; dx++)
      for (let dy = -1; dy <= 1; dy++) {
        const coast = coasts.get(cellOf(lon + dx, lat + dy)) ?? [];
        if (coast.some((point) => kilometres([lon, lat], point) < FAR)) return true;
      }
    return false;
  };

  return (place) => onIsland(place) && !nearMainland(place);
}

function push<T>(map: Map<string, T[]>, key: string, value: T): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

function squareKilometres(ring: Ring): number {
  const [, south, , north] = bounds(ring);
  return Math.abs(ringArea(ring)) * KM ** 2 * narrow((south + north) / 2);
}

/** Good enough for short ways, on both sides of the 180th meridian. */
function kilometres([ax, ay]: LonLat, [bx, by]: LonLat): number {
  const around = Math.abs(ax - bx) % 360;
  const dx = Math.min(around, 360 - around) * narrow((ay + by) / 2);
  return Math.hypot(dx, ay - by) * KM;
}
