import { describe, expect, it } from 'vitest';
import type { ActiveRow } from './data/territories.ts';
import { holderOf, stateLabels, weight } from './labels.ts';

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
