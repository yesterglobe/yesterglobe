import type { Instant } from '@atlas/chronology';
import type { LonLat, SceneFile } from '@atlas/format';
import earcut from 'earcut';
import { momentOf } from '../crowd.ts';
import { toMercator } from '../gl.ts';

/**
 * The quarter as shapes, in metres to the east and to the south of the well that the story is
 * about. So close to the ground the numbers of the whole world would be too coarse.
 */
export interface Model {
  /** The well in the middle, and how much of the world a metre is there. */
  origin: [number, number];
  metre: number;
  /** West, north, east and south end of what was drawn. */
  bounds: [number, number, number, number];
  /** x, y of each corner of the triangles on top of the blocks. */
  roofs: Float32Array;
  gardens: Float32Array;
  /** Where each house of the file stands. */
  houses: [number, number][];
  /** Both ends of each wall. */
  walls: Float32Array;
  /** Ends, width, metres to the well at both ends, and whether it is the well of the story. */
  ways: Float32Array;
  /** Where two wells are equally near: point, direction of the street, its width. */
  meets: Float32Array;
  /** One for each person: point, direction into the house, place in the row, moment, known. */
  people: Float32Array;
  /** Dots of the line that was measured back then, with their place along it from 0 to 1. */
  border: Float32Array;
  wells: { at: [number, number]; suspect: boolean; closed: Instant | null }[];
  /** Metres to walk to the farthest corner that belongs to the well of the story. */
  farthest: number;
}

export const SIZE = { roof: 2, wall: 4, way: 8, meet: 5, person: 7, dot: 3 } as const;

/** Days over which those are spread of whom no list knows the day. */
const UNKNOWN = 6;
const DOTS = 5.5;

export function modelOf(file: SceneFile): Model | null {
  const { outbreak, scene } = file;
  const wells = scene.outbreak?.wells;
  const middle = wells?.find(({ suspect }) => suspect) ?? wells?.[0];
  if (!outbreak || !wells || !middle) return null;
  const origin = toMercator(...middle.at);
  const metre = 1 / (40075016.7 * Math.cos((middle.at[1] * Math.PI) / 180));
  const local = ([lon, lat]: LonLat): [number, number] => {
    const [x, y] = toMercator(lon, lat);
    return [(x - origin[0]) / metre, (y - origin[1]) / metre];
  };

  const roofs: number[] = [];
  const gardens: number[] = [];
  const walls: number[] = [];
  const bounds: Model['bounds'] = [0, 0, 0, 0];
  for (const { properties, geometry } of file.ground.features) {
    const { what } = properties;
    if ((what !== 'block' && what !== 'garden') || geometry.type !== 'MultiPolygon') continue;
    for (const polygon of geometry.coordinates) {
      const flat: number[] = [];
      const holes: number[] = [];
      for (const [i, ring] of polygon.entries()) {
        if (i > 0) holes.push(flat.length / 2);
        const points = ring.map(local);
        for (const [j, [x, y]] of points.entries()) {
          bounds[0] = Math.min(bounds[0], x);
          bounds[1] = Math.min(bounds[1], y);
          bounds[2] = Math.max(bounds[2], x);
          bounds[3] = Math.max(bounds[3], y);
          const next = points[j + 1];
          // A ring ends where it began.
          if (!next) continue;
          flat.push(x, y);
          if (what === 'block') walls.push(x, y, ...next);
        }
      }
      const top = what === 'block' ? roofs : gardens;
      for (const i of earcut(flat, holes)) top.push(flat[i * 2] ?? 0, flat[i * 2 + 1] ?? 0);
    }
  }

  const ways: number[] = [];
  const meets: number[] = [];
  const ends = new Map<string, { suspect: boolean; put: number[] }>();
  let farthest = 0;
  for (const { from, to, width, metres, well } of outbreak.ways) {
    const suspect = wells[well] === middle;
    const [a, b] = [local(from), local(to)];
    ways.push(...a, ...b, width, ...metres, suspect ? 1 : 0);
    if (suspect) farthest = Math.max(farthest, metres[1]);
    const key = to.join();
    const other = ends.get(key);
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const put = [...b, (b[0] - a[0]) / length, (b[1] - a[1]) / length, width];
    // Two ways that end in the same point belong to different wells there.
    if (other && other.suspect !== suspect) meets.push(...(length > 1 ? put : other.put));
    else ends.set(key, { suspect, put });
  }

  const people: number[] = [];
  // Most of those without a day belong to the worst week, says the list.
  const peak = outbreak.days.reduce((a, b) => (b.seized > a.seized ? b : a)).t;
  for (const { at, facing, seized } of outbreak.houses) {
    const [x, y] = local(at);
    const angle = (facing * Math.PI) / 180;
    const inside = [-Math.sin(angle), Math.cos(angle)];
    seized
      .map((t, k) => ({
        t: t ?? peak + UNKNOWN * chance(x, y, k),
        known: t === null ? 0 : 1,
      }))
      .sort((a, b) => a.t - b.t)
      .forEach(({ t, known }, k) => {
        people.push(x, y, ...inside, k, t - file.start, known);
      });
  }

  return {
    origin,
    metre,
    bounds,
    roofs: Float32Array.from(roofs),
    gardens: Float32Array.from(gardens),
    houses: outbreak.houses.map(({ at }) => local(at)),
    walls: Float32Array.from(walls),
    ways: Float32Array.from(ways),
    meets: Float32Array.from(meets),
    people: Float32Array.from(people),
    border: dotted((scene.outbreak?.border?.line ?? []).map(local)),
    wells: wells.map((well) => ({
      at: local(well.at),
      suspect: well === middle,
      closed: well.closed ? momentOf(well.closed.t) : null,
    })),
    farthest,
  };
}

/** Points with the same distance along a closed line. */
function dotted(line: [number, number][]): Float32Array {
  const [first] = line;
  if (!first) return new Float32Array();
  const dots: number[] = [];
  let left = 0;
  let walked = 0;
  for (const [i, b] of [...line.slice(1), first].entries()) {
    const a = line[i] ?? first;
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (let s = left; s < length; s += DOTS) {
      const t = s / length;
      dots.push(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, walked + s);
      left = s + DOTS;
    }
    left = Math.max(0, left - length);
    walked += length;
  }
  return Float32Array.from(dots, (value, i) => (i % 3 === 2 ? value / walked : value));
}

/** A number from 0 to 1 that is always the same for the same person. */
function chance(x: number, y: number, k: number): number {
  const s = Math.sin(x * 12.9898 + y * 78.233 + k * 37.719) * 43758.5453;
  return s - Math.floor(s);
}
