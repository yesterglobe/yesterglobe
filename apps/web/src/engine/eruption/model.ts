import type { EruptionFile, LonLat, SceneFile } from '@atlas/format';
import earcut from 'earcut';
import { toMercator } from '../gl.ts';
import { knownFrom } from './hours.ts';
import { houses, monuments } from './solids.ts';

type Point = [number, number];

/** A town as shapes, in metres to the east and to the south of its middle. Times are hours. */
export interface Model {
  /** From longitude and latitude to metres. */
  local: (at: LonLat) => Point;
  origin: Point;
  metre: number;
  bounds: [west: number, north: number, east: number, south: number];
  squares: Float32Array;
  unexcavated: Float32Array;
  /** Point, direction of the face, material, hour in which the roof gave way, luck. */
  solids: Float32Array;
  /** One for each person: where, from which hour on, luck. */
  finds: Float32Array;
  places: Float32Array;
}

/** Metres of open land around the outermost house. */
const AROUND = 420;

export function modelOf(file: SceneFile, eruption: EruptionFile): Model {
  const origin = toMercator(...eruption.origin);
  const metre = 1 / (40075016.7 * Math.cos((eruption.origin[1] * Math.PI) / 180));
  const local = ([lon, lat]: LonLat): Point => {
    const [x, y] = toMercator(lon, lat);
    return [(x - origin[0]) / metre, (y - origin[1]) / metre];
  };
  const bounds: Model['bounds'] = [0, 0, 0, 0];
  const flat = { square: [] as number[], unexcavated: [] as number[] };
  const walls: { outline: Point[]; top: number[] }[] = [];
  for (const { properties, geometry } of file.ground.features) {
    if (geometry.type !== 'MultiPolygon') continue;
    for (const [ring] of geometry.coordinates) {
      const outline = (ring ?? []).slice(1).map(local);
      for (const [x, y] of outline) {
        bounds[0] = Math.min(bounds[0], x - AROUND);
        bounds[1] = Math.min(bounds[1], y - AROUND);
        bounds[2] = Math.max(bounds[2], x + AROUND);
        bounds[3] = Math.max(bounds[3], y + AROUND);
      }
      const top = earcut(outline.flat());
      const { what } = properties;
      if (what === 'city-wall') walls.push({ outline, top });
      if (what === 'square' || what === 'unexcavated')
        for (const i of top) flat[what].push(...(outline[i] ?? [0, 0]));
    }
  }
  const all = [houses(eruption), monuments(eruption, walls)];
  const solids = new Float32Array(all.reduce((sum, { length }) => sum + length, 0));
  solids.set(all[0] ?? [], 0);
  solids.set(all[1] ?? [], all[0]?.length ?? 0);
  return {
    local,
    origin,
    metre,
    bounds,
    squares: Float32Array.from(flat.square),
    unexcavated: Float32Array.from(flat.unexcavated),
    solids,
    finds: people(eruption, local),
    places: Float32Array.from(eruption.places.flatMap(({ at }) => [...local(at), 0, 0])),
  };
}

/** People who were found together lie close to each other. How exactly, the sources rarely say. */
function people(eruption: EruptionFile, local: (at: LonLat) => Point): Float32Array {
  const GOLDEN = Math.PI * (3 - Math.sqrt(5));
  return Float32Array.from(
    eruption.finds.flatMap(({ at, people, layer }) => {
      const [x, y] = local(at);
      const minute = knownFrom(eruption, layer);
      return Array.from({ length: people }, (_, i) => {
        const r = 1.9 * Math.sqrt(i);
        const luck = Math.abs((x * 0.137 + i * 0.618) % 1);
        return [x + Math.cos(i * GOLDEN) * r, y + Math.sin(i * GOLDEN) * r, minute / 60, luck];
      }).flat();
    }),
  );
}
