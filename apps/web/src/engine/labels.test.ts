import { parseDate } from '@atlas/chronology';
import { describe, expect, it } from 'vitest';
import type { ActiveRow } from './data/territories.ts';
import { gateClock, holderOf, stateLabels, weight } from './labels.ts';

const row = (key: string, name: string, area: number, part?: true): ActiveRow => ({
  row: 0,
  entityIndex: 0,
  entity: {
    key,
    name: { de: name, en: name },
    color: '#888888',
    dataset: 'borders',
    priority: 5,
    ...(part ? { part } : {}),
  },
  parts: new Uint32Array(),
  area,
  labels: [[0.25, 0.38, area]],
  isles: [],
});

const union = [
  row('united-states', 'Virginia', 100_000, true),
  row('united-states', 'Ohio', 110_000, true),
  row('united-states', 'Rhode Island', 3_000, true),
  row('united-states', 'United States', 2_000_000),
  row('mexico', 'Mexico', 1_900_000),
];
const label = (name: string) =>
  stateLabels(union, 'en').find((l) => l.properties.name === name)?.properties;

describe('names of states', () => {
  it('give way to the names of the parts at one zoom level', () => {
    const turn = label('United States')?.until ?? 0;
    expect(turn).toBeGreaterThan(2);
    expect(turn).toBeLessThan(6);
    expect(label('Virginia')?.from).toBeGreaterThanOrEqual(turn);
  });

  it('wait longer when a part is small', () => {
    expect(label('Rhode Island')?.min).toBeGreaterThan(label('Ohio')?.min ?? 99);
  });

  it('stay where a state has no parts', () => {
    expect(label('Mexico')?.until).toBe(99);
  });

  it('are written in another way than those of peoples', () => {
    const sauk = row('people:sauk', 'Sauk', 90_000);
    const labels = stateLabels(
      [...union, { ...sauk, entity: { ...sauk.entity, people: true } }],
      'en',
    );
    expect(labels.filter((l) => l.properties.people).map((l) => l.properties.name)).toEqual([
      'Sauk',
    ]);
  });

  it('stand once over a group of islands, even if two datasets know a part of it each', () => {
    const isles = (dataset: string, x: number): ActiveRow => {
      const own = row('tonga', 'Tonga', 100);
      return { ...own, entity: { ...own.entity, dataset }, isles: [[x, 0.55, 100]] };
    };
    const labels = stateLabels([isles('borders', 0.01), isles('others', 0.015)], 'en');
    expect(labels).toHaveLength(1);
    expect(labels[0]?.at[0]).toBeCloseTo(0.0125 * 360 - 180, 3);
  });

  it('stand on the sea between the islands of a people as well', () => {
    const isle = (y: number): ActiveRow => {
      const own = row('people:kalinago', 'Kalinago', 750);
      return { ...own, entity: { ...own.entity, people: true }, isles: [[0.33, y, 750]] };
    };
    const [between, ...more] = stateLabels([isle(0.45), isle(0.46)], 'en');
    expect(more).toEqual([]);
    expect(between?.properties).toMatchObject({ people: true, below: false });
    expect(stateLabels([isle(0.45)], 'en')[0]?.properties.below).toBe(true);
  });

  it('stay on the large island of a state that has small ones too', () => {
    const large = row('new-caledonia', 'New Caledonia', 16_500);
    const small: ActiveRow = {
      ...row('new-caledonia', 'New Caledonia', 900),
      isles: [[0.3, 0.4, 900]],
    };
    const places = stateLabels([large, small], 'en').map((l) => l.at[0]);
    expect(places[0]).toBeCloseTo(0.25 * 360 - 180, 3);
  });

  it('stand for the whole when somebody asks who holds the land', () => {
    expect(holderOf(union, 'state:united-states')?.name.en).toBe('United States');
  });
});

describe('names of events', () => {
  const years = (n: number) => n * 365;

  it('put a battle of today before a war that has gone on for years', () => {
    const war = { id: 'war', salience: 5, start: 0 };
    const battle = { id: 'battle', salience: 4, start: years(3) };
    expect(weight(battle, years(3), null)).toBeGreaterThan(weight(war, years(3), null));
    expect(weight(battle, years(0.5), null)).toBeLessThan(weight(war, years(0.5), null));
  });

  it('put the chosen event before all others', () => {
    const small = { id: 'small', salience: 1, start: 0 };
    const great = { id: 'great', salience: 5, start: years(3) };
    expect(weight(small, years(3), 'small')).toBeGreaterThan(weight(great, years(3), 'small'));
  });
});

describe('the clock at a gate', () => {
  const since = parseDate('1989-11-10T00:02+01:00').earliest;

  it('shows the time of the place, and the day from the next evening on', () => {
    expect(gateClock({ since, vague: null }, since + 0.1, 'de')).toBe('00:02');
    expect(gateClock({ since, vague: null }, since + 2, 'de')).toBe('10. Nov., 00:02');
    expect(gateClock({ since, vague: null }, since + 2, 'en')).toBe('10 Nov, 00:02');
  });

  it('says so if the source is not sure, or knows no clock', () => {
    expect(gateClock({ since, vague: 'about' }, since, 'de')).toBe('gegen 00:02');
    expect(gateClock({ since, vague: 'about' }, since, 'en')).toBe('about 00:02');
    expect(gateClock({ since, vague: 'day' }, since, 'en')).toBe('10 Nov');
  });
});
