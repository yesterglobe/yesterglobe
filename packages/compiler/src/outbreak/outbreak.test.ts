import { parseDate } from '@atlas/chronology';
import { type LonLat, OutbreakHouses, OutbreakStreets, type Way } from '@atlas/format';
import { describe, expect, it } from 'vitest';
import { daily, seizures } from './days.ts';
import { waysToWells } from './ways.ts';

/** Metres east and north of a corner in Soho. */
const at = (east: number, north: number): LonLat => [
  -0.1366 + east / (111_320 * Math.cos((51.5133 * Math.PI) / 180)),
  51.5133 + north / 111_320,
];
const street = (...points: [number, number][]) => ({ line: points.map((p) => at(...p)), width: 8 });
const longest = (ways: readonly Way[], well: number) =>
  Math.max(...ways.filter((way) => way.well === well).map(({ metres }) => metres[1]));

describe('the way to the nearest well', () => {
  it('cuts a street where two wells are equally far', () => {
    const ways = waysToWells([street([0, 0], [200, 0])], [at(0, 0), at(200, 0)]);
    expect(ways).toHaveLength(2);
    expect(longest(ways, 0)).toBeCloseTo(100, 0);
    expect(longest(ways, 1)).toBeCloseTo(100, 0);
  });
  it('goes along the streets and not through the houses', () => {
    // Back to back the wells are 40 metres apart, on foot 340.
    const round = street([0, 0], [150, 0], [150, 40], [0, 40]);
    const ways = waysToWells([round], [at(0, 0), at(0, 40)]);
    expect(longest(ways, 0)).toBeCloseTo(170, 0);
  });
  it('leads from a side street that ends at the edge of the next one', () => {
    const ways = waysToWells([street([-50, 0], [50, 0]), street([0, 5], [0, 60])], [at(-50, 0)]);
    expect(longest(ways, 0)).toBeCloseTo(110, 0);
  });
  it('leaves out a street that nobody can reach', () => {
    const ways = waysToWells([street([0, 0], [50, 0]), street([0, 90], [50, 90])], [at(0, 0)]);
    expect(longest(ways, 0)).toBeCloseTo(50, 0);
  });
});

describe('the day on which somebody fell ill', () => {
  const day = (text: string) => parseDate(text).earliest;
  const houses = (...list: object[]) =>
    OutbreakHouses.parse(
      list.map((house, i) => ({ street: 'Broad Street', at: at(i * 9, 0), facing: 0, ...house })),
    );
  const streets = (seized: Record<string, number>) =>
    OutbreakStreets.parse({ streets: { 'Broad Street': { dead: 9, seized } }, died: {} });
  const count = (all: readonly (number | null)[], text: string) =>
    all.filter((t) => t !== null && Math.floor(t) === day(text)).length;

  it('comes from the list of the street', () => {
    const list = streets({ '1854-08-31': 1, '1854-09-01': 3 });
    const all = seizures(houses({ dead: 3 }, { dead: 1 }), list).flatMap(({ seized }) => seized);
    expect([count(all, '1854-08-31'), count(all, '1854-09-01')]).toEqual([1, 3]);
  });
  it('is not given twice if a source tells it for the house', () => {
    const known = { dead: 1, seized: [{ time: '1854-08-31', people: 1 }] };
    const [first, second] = seizures(
      houses(known, { dead: 1 }),
      streets({ '1854-08-31': 1, '1854-09-01': 1 }),
    );
    expect(count(first?.seized ?? [], '1854-08-31')).toBe(1);
    expect(count(second?.seized ?? [], '1854-09-01')).toBe(1);
  });
  it('stays open where nobody wrote it down', () => {
    const [house] = seizures(houses({ dead: 2 }), streets({ '1854-09-02': 1 }));
    expect(house?.seized).toHaveLength(2);
    expect(house?.seized[1]).toBeNull();
  });
  it('is the same each time', () => {
    const list = streets({ '1854-09-01': 2, '1854-09-04': 2 });
    const run = () => seizures(houses({ dead: 2 }, { dead: 2 }), list);
    expect(run()).toEqual(run());
  });
  it('has a line of its own, even if nothing happened on it', () => {
    const list = OutbreakStreets.parse({
      streets: { 'Broad Street': { dead: 2, seized: { '1854-08-31': 2 } } },
      died: { '1854-09-02': 1 },
    });
    expect(daily(list)).toEqual([
      { t: day('1854-08-31'), seized: 2, died: 0 },
      { t: day('1854-09-01'), seized: 0, died: 0 },
      { t: day('1854-09-02'), seized: 0, died: 1 },
    ]);
  });
});
