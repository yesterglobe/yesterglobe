import { type Instant, parseDate, parseSpan } from '@atlas/chronology';
import type { OutbreakFile, OutbreakHouses, OutbreakStreets } from '@atlas/format';

type House = OutbreakHouses[number];

/**
 * Gives every person a day. For a few houses a source tells it, for a street only how many fell
 * ill on which day. Those days are spread over its houses, always in the same way. Nothing in the
 * picture tells more than the list of the street does, and the legend says so.
 */
export function seizures(
  houses: OutbreakHouses,
  { streets }: OutbreakStreets,
): OutbreakFile['houses'] {
  const own = houses.map(({ seized }) =>
    seized.flatMap(({ time, people }) => {
      const { start, end } = parseSpan(time);
      return between(start.earliest, end?.latest ?? start.latest, people);
    }),
  );
  const given = houses.map((): (Instant | null)[] => []);
  for (const name of new Set(houses.map(({ street }) => street))) {
    const listed = new Map(
      Object.entries(streets[name]?.seized ?? {}).map(([day, people]) => [
        parseDate(day).earliest,
        people,
      ]),
    );
    const open: { house: number; order: number }[] = [];
    for (const [i, house] of houses.entries()) {
      if (house.street !== name) continue;
      const known = own[i] ?? [];
      if (house.listed)
        for (const t of known) {
          const day = Math.floor(t);
          listed.set(day, (listed.get(day) ?? 0) - 1);
        }
      for (let k = known.length; k < house.dead; k++)
        open.push({ house: i, order: chance(house, k) });
    }
    open.sort((a, b) => a.order - b.order);
    const days = [...listed].flatMap(([day, people]) => between(day, day + 1, Math.max(0, people)));
    days.sort((a, b) => a - b);
    for (const [k, { house }] of open.entries()) {
      // More days than people, because the map lacks some of them: take them evenly.
      const at =
        days.length > open.length ? Math.floor(((k + 0.5) * days.length) / open.length) : k;
      given[house]?.push(days[at] ?? null);
    }
  }
  return houses.map(({ street, at, facing }, i) => ({
    street,
    at,
    facing,
    seized: [...(own[i] ?? []), ...(given[i] ?? [])].sort(
      (a, b) => (a ?? Number.POSITIVE_INFINITY) - (b ?? Number.POSITIVE_INFINITY),
    ),
  }));
}

/** Moments with the same distance to each other. */
function between(from: Instant, to: Instant, people: number): Instant[] {
  return Array.from({ length: people }, (_, i) => from + ((to - from) * (i + 0.5)) / people);
}

/** Mixes the houses of a street, so that no day wanders along it from one end to the other. */
function chance({ at: [lon, lat] }: House, k: number): number {
  const x = Math.sin(lon * 1e4 * 12.9898 + lat * 1e4 * 78.233 + k * 37.719) * 43758.5453;
  return x - Math.floor(x);
}

/** How many fell ill and how many died on each day, in the whole quarter. */
export function daily({ streets, died }: OutbreakStreets): OutbreakFile['days'] {
  const days = new Map<Instant, { seized: number; died: number }>();
  const add = (date: string, what: 'seized' | 'died', people: number) => {
    const t = parseDate(date).earliest;
    const day = days.get(t) ?? { seized: 0, died: 0 };
    day[what] += people;
    days.set(t, day);
  };
  for (const { seized } of Object.values(streets))
    for (const [date, people] of Object.entries(seized)) add(date, 'seized', people);
  for (const [date, people] of Object.entries(died)) add(date, 'died', people);
  const [first, last] = [Math.min(...days.keys()), Math.max(...days.keys())];
  return Array.from({ length: last - first + 1 }, (_, i) => ({
    t: first + i,
    ...(days.get(first + i) ?? { seized: 0, died: 0 }),
  }));
}
