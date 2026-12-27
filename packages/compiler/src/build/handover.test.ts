import { fromCivil } from '@atlas/chronology';
import { describe, expect, it } from 'vitest';
import { type Polygon, ringArea } from '../geo/rings.ts';
import { type Handovers, handOver } from './handover.ts';
import type { TerritoryRow } from './territories.ts';

const square = (x: number, size = 10): Polygon => [
  [
    [x, 0],
    [x + size, 0],
    [x + size, size],
    [x, size],
    [x, 0],
  ],
];
const [island, isle, mainland] = [square(0), square(100), square(200, 40)];
const row = (en: string, from: number, to: number, ...polygons: Polygon[]): TerritoryRow => ({
  entity: en.toLowerCase(),
  name: { de: en, en },
  dataset: 'world',
  from: fromCivil(from),
  to: fromCivil(to + 1),
  polygons,
});
const on = (from: string, of = 'Empire', to = 'Jamaica'): Handovers => [
  { of, to, from, because: 'It became independent.', source: 'https://example.org' },
];
const day = fromCivil(1962, 8, 6);
const owners = (rows: TerritoryRow[], when: number, piece: Polygon) =>
  rows
    .filter((r) => r.from <= when && r.to > when && r.polygons.includes(piece))
    .map((r) => r.name.en);

describe('land that changes hands on a day', () => {
  it('leaves the old owner on that day, where the source is months late', () => {
    const rows = [
      row('Empire', 1950, 1962, island, isle),
      row('Empire', 1963, 1970, isle),
      row('Jamaica', 1963, 2024, island),
    ];
    const result = handOver(rows, on('1962-08-06'));
    expect(owners(result, day - 1, island)).toEqual(['Empire']);
    expect(owners(result, day, island)).toEqual(['Jamaica']);
    expect(owners(result, day, isle)).toEqual(['Empire']);
  });

  it('stays with the old owner until then, where the source is years early', () => {
    const rows = [
      row('Empire', 1950, 1958, island, isle),
      row('Empire', 1959, 1970, isle),
      row('Jamaica', 1959, 1960, island),
      row('Jamaica', 1961, 2024, island),
    ];
    const result = handOver(rows, on('1962-08-06'));
    for (const when of [fromCivil(1959), fromCivil(1961), day - 1])
      expect(owners(result, when, island)).toEqual(['Empire']);
    expect(owners(result, day, island)).toEqual(['Jamaica']);
  });

  it('leaves alone what the new owner held before', () => {
    const zone = square(210);
    const around: Polygon = [...mainland, ...zone];
    const rows = [
      row('Empire', 1950, 1970, zone, isle),
      row('Panama', 1940, 1961, around),
      row('Panama', 1962, 2024, mainland),
    ];
    const result = handOver(rows, on('1962-01-01', 'Empire', 'Panama'));
    expect(owners(result, fromCivil(1950), around)).toEqual(['Panama']);
    expect(owners(result, fromCivil(1961), zone)).toEqual(['Empire']);
    expect(owners(result, fromCivil(1962), zone)).toEqual([]);
    expect(owners(result, fromCivil(1962), isle)).toEqual(['Empire']);
  });

  it('is cut out of the land of an empire where a new border runs through it', () => {
    const strip = (from: number, to: number): Polygon => [
      [
        ...[from, to].map((x): [number, number] => [x, 0]),
        ...[to, from].map((x): [number, number] => [x, 1000]),
        [from, 0],
      ],
    ];
    const whole: Polygon = [
      [
        [0, 0],
        [1000, 0],
        [2000, 0],
        [2000, 1000],
        [1000, 1000],
        [0, 1000],
        [0, 0],
      ],
    ];
    const rows = [
      row('Empire', 1950, 1962, whole),
      row('Empire', 1963, 1970, strip(0, 1000)),
      row('Jamaica', 1963, 2024, strip(1000, 2000)),
    ];
    const result = handOver(rows, on('1962-08-06'));
    const size = (when: number, name: string) =>
      result
        .filter((r) => r.name.en === name && r.from <= when && r.to > when)
        .flatMap((r) => r.polygons)
        .reduce((sum, p) => sum + Math.abs(ringArea(p[0] ?? [])), 0);
    expect([size(day - 1, 'Empire'), size(day - 1, 'Jamaica')]).toEqual([2e6, 0]);
    expect([size(day, 'Empire'), size(day, 'Jamaica')]).toEqual([1e6, 1e6]);

    // The same where the source is years early.
    const later = handOver(rows, on('1965-08-06'));
    const early = later.filter((r) => r.name.en === 'Empire' && r.from === fromCivil(1963));
    expect(early.flatMap((r) => r.polygons)).toHaveLength(2);
    expect(later.filter((r) => r.name.en === 'Jamaica')).toMatchObject([
      { from: fromCivil(1965, 8, 6) },
    ]);
  });

  it('is an error where the names do not fit, so that a typo is not a wrong map', () => {
    const rows = [row('Empire', 1950, 1962, isle), row('Jamaica', 1963, 2024, island)];
    expect(() => handOver(rows, on('1962-08-06'))).toThrow('never held');
    const late = [row('Empire', 1950, 1960, island), row('Jamaica', 1963, 2024, island)];
    expect(() => handOver(late, on('1962-08-06'))).toThrow('is gone before');
  });
});
