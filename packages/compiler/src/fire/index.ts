import { type Calendar, type Instant, parseDate } from '@atlas/chronology';
import type { FireBuilding, FireFile, LonLat, Scene, SceneFile } from '@atlas/format';
import { chance, type House, outline, settle } from './houses.ts';
import { type Point, planeOf } from './plane.ts';
import { minuteAt, spread } from './spread.ts';

/** Metres, if nobody measured a building: that of an ordinary parish church. */
const SIZE = { church: [26, 14], cathedral: [160, 34], castle: [36, 33], hall: [34, 14] } as const;
/** Minutes by which neighbours burned earlier or later than each other. */
const LUCK = 50;

type Features = SceneFile['ground']['features'];

/** Works out how a fire went through a city, from the places whose time is known. */
export function kindle(
  fire: NonNullable<Scene['fire']>,
  buildings: readonly FireBuilding[],
  ground: Features,
  start: Instant,
  calendar: Calendar | undefined,
): FireFile {
  const begins = fire.places.find(({ what }) => what === 'begins');
  if (!begins) throw new Error('a fire begins somewhere');
  const plane = planeOf(begins.at);
  const minuteOf = (t: string) => (momentOf(t, calendar) - start) * 1440;
  const shapes = (what: string, burnt = false) =>
    ground
      .filter(({ properties: p }) => p.what === what && (p.burnt ?? false) === burnt)
      .flatMap(({ geometry }) => (geometry.type === 'MultiPolygon' ? geometry.coordinates : []))
      .map((rings) => rings.map((ring) => ring.map(plane)));

  const field = spread(
    shapes('burnt').flat(),
    fire.places
      .filter(({ what }) => what !== 'seen')
      .map(({ at, t }) => ({ at: plane(at), minute: minuteOf(t) })),
  );
  const standing = buildings.map(({ at, length, width, ...rest }) => ({
    ...rest,
    at: plane(at),
    length: length ?? SIZE[rest.what][0],
    width: width ?? SIZE[rest.what][1],
  }));
  const decimetres = (metres: number) => Math.round(metres * 10);
  const row = ({ at, facing, width, depth }: House, minute: number) => [
    ...at.map(decimetres),
    Math.round(facing),
    decimetres(width),
    decimetres(depth),
    minute,
  ];
  return {
    origin: begins.at,
    field,
    houses: [
      ...settle(shapes('block', true), fire.houses.burnt, standing).flatMap((house) => {
        const luck = (chance(...house.at, 7) - 0.3) * LUCK;
        const minute = Math.round(minuteAt(field, house.at) + luck);
        return row(house, Math.max(minuteOf(begins.t), minute));
      }),
      ...outline(shapes('block'), standing).flatMap((house) => row(house, -1)),
    ],
    buildings: standing.map(({ at, burnt, t, ...rest }) => ({
      ...rest,
      burnt,
      at: at.map((metres) => decimetres(metres) / 10) as Point,
      minute: burnt ? (t ? minuteOf(t) : minuteAt(field, at)) : null,
    })),
    places: fire.places.map(({ id, name, at, t, what, short, text }) => ({
      id,
      name,
      at: at as LonLat,
      t: momentOf(t, calendar),
      what,
      vague: parseDate(t, calendar).precision !== 'minute',
      ...(short && { short }),
      ...(text && { text }),
    })),
    wind: fire.wind.map(({ t, from, strength }) => ({ minute: minuteOf(t), from, strength })),
  };
}

/** A day without a clock stands for its middle. */
function momentOf(text: string, calendar: Calendar | undefined): Instant {
  const { precision, earliest, latest } = parseDate(text, calendar);
  return precision === 'minute' ? earliest : (earliest + latest) / 2;
}
