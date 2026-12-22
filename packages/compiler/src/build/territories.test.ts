import { fromCivil } from '@atlas/chronology';
import { describe, expect, it } from 'vitest';
import { fromCliopatria, type Years } from './territories.ts';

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
