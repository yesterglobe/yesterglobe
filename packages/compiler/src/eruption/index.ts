import { type Calendar, type Instant, parseDate, parseSpan } from '@atlas/chronology';
import type { EruptionFile, Finds, LonLat, Scene, SceneFile, TownBuilding } from '@atlas/format';
import type { z } from 'zod';
import { chance } from '../fire/houses.ts';
import { type Point, planeOf } from '../fire/plane.ts';
import { area, divide, middle } from './lots.ts';

type Eruption = NonNullable<Scene['eruption']>;
type Layer = EruptionFile['layers'][number];
/** A roof that never gives way. */
export const NEVER = -1;

/** Works out how a town was buried: how deep, when each roof fell in, and how far each cloud came. */
export function bury(
  eruption: Eruption,
  buildings: readonly TownBuilding[],
  finds: z.output<typeof Finds>,
  ground: SceneFile['ground']['features'],
  start: Instant,
  calendar: Calendar | undefined,
): EruptionFile {
  const blocks = ground
    .filter(({ properties }) => properties.what === 'block')
    .flatMap(({ geometry }) => (geometry.type === 'MultiPolygon' ? geometry.coordinates : []))
    .flatMap(([outline]) => (outline ? [outline.slice(1)] : []));
  const origin = centre(blocks.flat());
  const plane = planeOf(origin);
  const minuteOf = (t: string) => Math.round((parseDate(t, calendar).earliest - start) * 1440);
  const layers = eruption.layers.map(({ name, what, time, depth }): Layer => {
    const { start: from, end: to } = parseSpan(time);
    const minute = (t: Instant) => Math.round((t - start) * 1440);
    return {
      name,
      what,
      depth,
      from: minute(from.earliest),
      to: minute((to ?? from).earliest),
    };
  });
  const [mx, my] = plane(eruption.mountain.at);
  const far = Math.hypot(mx, my);
  const uphill: Point = [mx / far, my / far];
  /** The same house always has the same luck. */
  const gives = ([x, y]: Point) => {
    const { from, to, held } = eruption.roofs;
    if (chance(x, y, 29) < held) return NEVER;
    return when(layers, from + (to - from) * chance(x, y, 17));
  };
  const standing = buildings.map(({ name, what, at, facing, length, width }) => {
    const place = plane(at);
    return { name, what, facing, length, width, at: place, minute: gives(place) };
  });
  const dm = (metres: number) => Math.round(metres * 10);
  const told = <T extends { id: string }>({
    id,
    name,
    at,
    short,
    text,
  }: T & Pick<Eruption['places'][number], 'name' | 'at' | 'short' | 'text'>) => ({
    id,
    name,
    at: at as LonLat,
    short,
    text,
  });
  return {
    origin,
    mountain: { name: eruption.mountain.name, at: eruption.mountain.at as LonLat },
    uphill,
    lots: blocks
      .flatMap((block) => divide(block.map(plane)))
      .filter((lot) => !standing.some((building) => covers(building, middle(lot))))
      .map((lot) => {
        const at = middle(lot);
        // How high the single houses were is known for few of them. Most had one storey or two.
        const high = area(lot) > 90 ? 4.6 + 3.4 * chance(...at, 23) : 3.4;
        return [dm(high), gives(at), ...lot.flat().map(dm)];
      }),
    buildings: standing,
    finds: finds.map(({ id, name, at, people, layer, text }) => ({
      id,
      name,
      at: at as LonLat,
      people,
      layer,
      ...(text && { text }),
    })),
    layers,
    currents: eruption.currents.map((current) => {
      const [x, y] = plane(current.at);
      return {
        ...told(current),
        minute: minuteOf(current.t),
        minutes: current.minutes,
        stopped: current.stopped ? x * uphill[0] + y * uphill[1] : null,
      };
    }),
    column: eruption.column.map(({ t, km }) => ({ minute: minuteOf(t), km })),
    reached: eruption.reached.map(({ id, name, at, t, short, text }) => ({
      ...{ id, name, at: at as LonLat, minute: minuteOf(t) },
      ...(short && text && { short, text }),
    })),
    places: eruption.places.map(told),
  };
}

/** The minute in which the pumice was so deep. Only pumice counts: ash came when it was over. */
export function when(layers: readonly Layer[], depth: number): number {
  let under = 0;
  for (const layer of layers) {
    if (layer.what === 'ash') continue;
    if (under + layer.depth >= depth)
      return Math.round(layer.from + ((layer.to - layer.from) * (depth - under)) / layer.depth);
    under += layer.depth;
  }
  return NEVER;
}

/** The middle of the frame around all points. */
function centre(points: readonly LonLat[]): LonLat {
  const half = (axis: 0 | 1) => {
    const all = points.map((p) => p[axis]);
    return (Math.min(...all) + Math.max(...all)) / 2;
  };
  return [half(0), half(1)];
}

/** Whether a point lies under a building. An arena is round, everything else has corners. */
function covers(
  { at, facing, length, width, what }: EruptionFile['buildings'][number],
  [x, y]: Point,
): boolean {
  const angle = (facing * Math.PI) / 180;
  const [dx, dy] = [x - at[0], y - at[1]];
  const along = Math.abs(dx * Math.sin(angle) - dy * Math.cos(angle)) / (length / 2);
  const across = Math.abs(dx * Math.cos(angle) + dy * Math.sin(angle)) / (width / 2);
  return what === 'arena' ? Math.hypot(along, across) < 1 : Math.max(along, across) < 1;
}
