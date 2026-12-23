import { fromCivil } from '@atlas/chronology';
import type { Dataset } from '@atlas/format';
import { describe, expect, it } from 'vitest';
import { applyPriorities, fromCliopatria, type TerritoryRow, type Years } from './territories.ts';

const state = (FromYear: number, ToYear: number): GeoJSON.Feature => ({
  type: 'Feature',
  properties: { Name: 'Kingdom of Greece', FromYear, ToYear, Wikidata: '' },
  geometry: { type: 'MultiPolygon', coordinates: [] },
});

describe('borders from a source that knows only years', () => {
  const years: Years = {
    1941: { from: '1941-04-30', because: 'Occupied in April.', source: 'https://example.org' },
  };

  it('hold from the first of January to the end of the last year', () => {
    expect(fromCliopatria(state(1936, 1938))).toMatchObject({
      from: fromCivil(1936),
      to: fromCivil(1939),
    });
  });

  it('change on the day we name, for the old owner and the new one alike', () => {
    const day = fromCivil(1941, 4, 30);
    expect(fromCliopatria(state(1936, 1940), years)?.to).toBe(day);
    expect(fromCliopatria(state(1941, 1941), years)).toMatchObject({
      from: day,
      to: fromCivil(1942),
    });
  });

  it('know no year 0 in the source', () => {
    expect(fromCliopatria(state(-1, 1))).toMatchObject({ from: fromCivil(0), to: fromCivil(2) });
  });
});

describe('a dataset about a part of the world', () => {
  const grid = (degrees: number, from: number) => Math.round(((degrees + from) * 2 ** 22) / 360);
  const row = (entity: string, [w, s, e, n]: [number, number, number, number]): TerritoryRow => {
    const corner = (x: number, y: number): [number, number] => [grid(x, 180), grid(y, 90)];
    const ring = [corner(w, s), corner(e, s), corner(e, n), corner(w, n), corner(w, s)];
    const time = { from: fromCivil(1936), to: fromCivil(1942) };
    return {
      entity,
      name: { de: entity, en: entity },
      dataset: 'europe',
      ...time,
      polygons: [[ring]],
    };
  };
  const europe = {
    id: 'europe',
    priority: 10,
    scope: { time: { start: '1936-01-01', end: '1941-12-31' }, bbox: [-11, 35, 45, 70] },
  } as unknown as Dataset;

  it('keeps a large state that reaches far beyond it, but not a strip of another', () => {
    const rows = [row('soviet-union', [32, 45, 180, 75]), row('algeria', [-8, 19, 11, 36.5])];
    expect(applyPriorities(rows, [europe]).map((r) => r.entity)).toEqual(['soviet-union']);
  });

  it('replaces an island that was drawn beside its true place, but not the coast next to it', () => {
    const rough = { ...row('empire', [20, 40, 20.6, 40.6]), dataset: 'world' };
    const coast = { ...row('kingdom', [20.8, 38, 24, 42]), dataset: 'world' };
    const rows = [rough, coast, row('colony', [20.4, 40.3, 21, 40.9])];
    const world = { ...europe, id: 'world', priority: 0 } as Dataset;
    const found = applyPriorities(rows, [world, europe]).map((r) => r.entity);
    expect(found).toEqual(['kingdom', 'colony']);
  });
});
