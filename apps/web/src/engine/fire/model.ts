import type { FireFile, LonLat, SceneFile } from '@atlas/format';
import earcut from 'earcut';
import { toMercator } from '../gl.ts';
import { NEVER } from './hours.ts';
import { solids } from './solids.ts';

/**
 * A burning city as shapes, in metres to the east and to the south of where the fire began. Times
 * are hours since the scene began. So close to the ground the numbers of the whole world would be
 * too coarse.
 */
export interface Model {
  origin: [number, number];
  /** How much of the world a metre is there. */
  metre: number;
  /** West, north, east and south end of what was drawn. */
  bounds: Bounds;
  /** Middle, front, width, depth, height, hour and luck of each house. */
  houses: Float32Array;
  /** x, y and the hour of each corner of the triangles on the ground. -1 where nothing burned. */
  yards: Float32Array;
  water: Float32Array;
  gardens: Float32Array;
  /** Walls, churches, the bridge: point, direction of the face, material, hour, luck. */
  solids: Float32Array;
  /** Where a source names an hour: point, hour, 1 if the ground burned then, 2 if it has a text. */
  places: Float32Array;
}
type Bounds = [west: number, north: number, east: number, south: number];

export const SIZE = { house: 9, ground: 3, solid: 9 } as const;
export function modelOf(file: SceneFile, fire: FireFile): Model {
  const origin = toMercator(...fire.origin);
  const metre = 1 / (40075016.7 * Math.cos((fire.origin[1] * Math.PI) / 180));
  const local = ([lon, lat]: LonLat): [number, number] => {
    const [x, y] = toMercator(lon, lat);
    return [(x - origin[0]) / metre, (y - origin[1]) / metre];
  };
  const bounds: Bounds = [0, 0, 0, 0];
  const ground = { block: [] as number[], water: [] as number[], garden: [] as number[] };
  for (const { properties, geometry } of file.ground.features) {
    const { what, burnt } = properties;
    if (geometry.type !== 'MultiPolygon' || !(what in ground)) continue;
    for (const polygon of geometry.coordinates) {
      const flat: number[] = [];
      const holes: number[] = [];
      for (const [i, ring] of polygon.entries()) {
        if (i > 0) holes.push(flat.length / 2);
        // A ring ends where it began.
        for (const [x, y] of ring.slice(1).map(local)) {
          flat.push(x, y);
          if (what !== 'block') continue;
          bounds[0] = Math.min(bounds[0], x);
          bounds[1] = Math.min(bounds[1], y);
          bounds[2] = Math.max(bounds[2], x);
          bounds[3] = Math.max(bounds[3], y);
        }
      }
      for (const i of earcut(flat, holes))
        ground[what as keyof typeof ground].push(
          flat[i * 2] ?? 0,
          flat[i * 2 + 1] ?? 0,
          burnt ? 0 : NEVER,
        );
    }
  }
  const houses = new Float32Array((fire.houses.length / 6) * SIZE.house);
  for (let i = 0; i < fire.houses.length / 6; i++) {
    const [x = 0, y = 0, facing = 0, width = 0, depth = 0, minute = 0] = fire.houses.slice(
      i * 6,
      i * 6 + 6,
    );
    const luck = chance(x, y);
    const angle = (facing * Math.PI) / 180;
    // No source tells how high the single houses were, only that they had several storeys.
    const height = 7.5 + 4.5 * luck;
    const hour = minute < 0 ? NEVER : minute / 60;
    houses.set(
      [
        x / 10,
        y / 10,
        Math.sin(angle),
        -Math.cos(angle),
        width / 10,
        depth / 10,
        height,
        hour,
        luck,
      ],
      i * SIZE.house,
    );
  }
  return {
    origin,
    metre,
    bounds,
    houses,
    yards: Float32Array.from(ground.block),
    water: Float32Array.from(ground.water),
    gardens: Float32Array.from(ground.garden),
    solids: solids(fire, file.ground.features, local),
    places: Float32Array.from(
      fire.places.flatMap(({ at, t, what, text }) => [
        ...local(at),
        (t - file.start) * 24,
        (what === 'seen' ? 0 : 1) + (text ? 2 : 0),
      ]),
    ),
  };
}

/** Always the same number from 0 to 1 for the same house. */
export function chance(x: number, y: number): number {
  const s = Math.sin(x * 1.29898 + y * 7.8233) * 43758.5453;
  return s - Math.floor(s);
}
