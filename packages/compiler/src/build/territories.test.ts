import { fromCivil, ONGOING } from '@atlas/chronology';
import type { Dataset } from '@atlas/format';
import { describe, expect, it } from 'vitest';
import type { Polygon } from '../geo/rings.ts';
import type { Atlas } from '../load.ts';
import {
  applyPriorities,
  fromCliopatria,
  markParts,
  type Renamed,
  rename,
  type TerritoryRow,
  type Years,
} from './territories.ts';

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

  it('stay after the last year of the source, because no state ended there', () => {
    expect(fromCliopatria(state(1991, 2023), {}, 2024)?.to).toBe(fromCivil(2024));
    expect(fromCliopatria(state(1991, 2024), {}, 2024)?.to).toBe(ONGOING);
  });

  it('change on the day we name, for the old owner and the new one alike', () => {
    const day = fromCivil(1941, 4, 30);
    expect(fromCliopatria(state(1936, 1940), years)?.to).toBe(day);
    expect(fromCliopatria(state(1941, 1941), years)).toMatchObject({
      from: day,
      to: fromCivil(1942),
    });
  });

  it('skip a wrong picture of one state and leave the others alone', () => {
    const skip: Years = {
      1938: {
        from: '1941-04-30',
        only: ['Kingdom of Greece'],
        because: 'the picture of 1938 to 1940 is wrong',
        source: 'https://example.org',
      },
    };
    const day = fromCivil(1941, 4, 30);
    const other = state(1938, 1940);
    other.properties = { ...other.properties, Name: 'Kingdom of Italy' };
    expect(fromCliopatria(state(1936, 1937), { ...years, ...skip })?.to).toBe(day);
    expect(fromCliopatria(state(1938, 1940), { ...years, ...skip })).toBeNull();
    expect(fromCliopatria(other, skip)).toMatchObject({
      from: fromCivil(1938),
      to: fromCivil(1941),
    });
  });

  it('change on different days of one year in different parts of the world', () => {
    const cuba = { from: '1902-05-20', only: ['Cuba'], because: '', source: 'https://example.org' };
    const panama = { ...cuba, from: '1903-11-03', only: ['Panama'] };
    const begin = (Name: string) => {
      const row = state(1905, 1907);
      row.properties = { ...row.properties, Name };
      return fromCliopatria(row, { 1905: [cuba, panama] })?.from;
    };
    expect(begin('Cuba')).toBe(fromCivil(1902, 5, 20));
    expect(begin('Panama')).toBe(fromCivil(1903, 11, 3));
    expect(begin('Chile')).toBe(fromCivil(1905));
  });

  it('know no year 0 in the source', () => {
    expect(fromCliopatria(state(-1, 1))).toMatchObject({ from: fromCivil(0), to: fromCivil(2) });
  });
});

describe('a state that became another one within its borders', () => {
  const renamed: Renamed = [
    {
      name: 'Kingdom of Greece',
      from: '1924-03-25',
      to: { entity: 'greece', name: { de: 'Griechenland', en: 'Greece' } },
      because: 'It became a republic.',
      source: 'https://example.org',
    },
  ];
  const at = (lon: number, lat: number): Polygon => {
    const [x, y] = [((lon + 180) * 2 ** 22) / 360, ((lat + 90) * 2 ** 22) / 360];
    return [
      [
        [x, y],
        [x + 9, y],
        [x, y + 9],
        [x, y],
      ],
    ];
  };
  const crete = at(25, 35);
  const athens = at(23.7, 38);
  const rows = (from: number, to: number, change = renamed) => {
    const row = fromCliopatria(state(from, to));
    return row ? rename({ ...row, dataset: 'world', polygons: [athens, crete] }, change) : [];
  };
  const day = fromCivil(1924, 3, 25);

  it('changes its name on that day', () => {
    expect(rows(1920, 1930)).toMatchObject([
      { entity: 'kingdom-of-greece', from: fromCivil(1920), to: day },
      { entity: 'greece', name: { en: 'Greece' }, from: day, to: fromCivil(1931) },
    ]);
  });

  it('keeps one name where the day lies outside', () => {
    expect(rows(1920, 1922)).toMatchObject([{ entity: 'kingdom-of-greece' }]);
    expect(rows(1925, 1930)).toMatchObject([{ entity: 'greece', from: fromCivil(1925) }]);
  });

  it('gets its later name back where the source has it too early', () => {
    const until = renamed.map((r) => ({ ...r, until: '1926-01-01' }));
    expect(rows(1920, 1930, until).map((r) => [r.entity, r.to])).toEqual([
      ['kingdom-of-greece', day],
      ['greece', fromCivil(1926)],
      ['kingdom-of-greece', fromCivil(1931)],
    ]);
  });

  it('is another one in one place only, where the source mixes two up', () => {
    const inCrete = renamed.map((r): Renamed[number] => ({ ...r, bbox: [23, 34, 27, 36] }));
    expect(rows(1925, 1930, inCrete)).toMatchObject([
      { entity: 'kingdom-of-greece', polygons: [athens] },
      { entity: 'greece', polygons: [crete] },
    ]);
  });

  it('loses land that the source gives to it too early', () => {
    const early = renamed.map((r): Renamed[number] => ({
      ...r,
      from: '1920-01-01',
      until: '1922-06-01',
      bbox: [23, 34, 27, 36],
      to: null,
    }));
    expect(rows(1920, 1930, early)).toMatchObject([
      { from: fromCivil(1920), to: fromCivil(1922, 6, 1), polygons: [athens] },
      { from: fromCivil(1922, 6, 1), to: fromCivil(1931), polygons: [athens, crete] },
    ]);
  });

  it('leaves a place to nobody, whatever name the source has there', () => {
    const nobody: Renamed = [
      {
        from: '1920-01-01',
        until: '1935-01-01',
        bbox: [23, 34, 27, 36],
        to: null,
        because: 'Nobody lived there.',
        source: 'https://example.org',
      },
    ];
    expect(rows(1920, 1930, [...renamed, ...nobody])).toMatchObject([
      { entity: 'kingdom-of-greece', polygons: [athens] },
      { entity: 'greece', polygons: [athens] },
    ]);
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

  it('leaves large land that the better dataset does not know, but no small islands', () => {
    // Most of the state is replaced. Cuba stays, a crumb beside the coast goes.
    const world = { ...europe, id: 'world', priority: 0 } as Dataset;
    const shape = (box: [number, number, number, number]) => row('union', box).polygons;
    const old = {
      ...row('old-union', [20, 40, 30, 50]),
      dataset: 'world',
      polygons: [
        [20, 40, 30, 50],
        [32, 40, 36, 42],
        [31, 45, 31.2, 45.2],
      ].flatMap((b) => shape(b as [number, number, number, number])),
    };
    const found = applyPriorities([old, row('union', [20, 40, 30, 50])], [world, europe]);
    const during = found.find((r) => r.entity === 'old-union' && r.from >= fromCivil(1936));
    expect(during?.polygons).toEqual(shape([32, 40, 36, 42]));
  });

  it('drops no island of a dataset that names the holder of every island itself', () => {
    const islands = { ...europe, id: 'islands', priority: 4 } as Dataset;
    const known = {
      ...row('kingdom', [10, 40, 12, 42]),
      dataset: 'islands',
      polygons: [row('', [10, 40, 12, 42]), row('', [14, 40, 14.4, 40.4])].flatMap(
        (r) => r.polygons,
      ),
    };
    const rows = [known, row('union', [10, 40, 12, 42])];
    const held = applyPriorities(rows, [islands, europe]).filter((r) => r.entity === 'kingdom');
    expect(held.map((r) => r.polygons.length)).toEqual([1]);
  });

  it('takes no land from a people, and a people takes none from a state', () => {
    const land: TerritoryRow = { ...row('people:sami', [18, 66, 26, 69]), people: true };
    const rows = [{ ...land, dataset: 'lands' }, row('sweden', [12, 56, 24, 69])];
    const lands = { ...europe, id: 'lands', priority: 0 } as Dataset;
    const better = { ...europe, id: 'lands', priority: 20 } as Dataset;
    for (const datasets of [
      [lands, europe],
      [europe, better],
    ])
      expect(
        applyPriorities(rows, datasets)
          .map((r) => r.entity)
          .sort(),
      ).toEqual(['people:sami', 'sweden']);
  });

  it('leaves the old picture on days for which it shows nothing', () => {
    const texas = { ...row('texas', [20, 40, 24, 44]), dataset: 'world' };
    const state = { ...row('union', [20, 40, 24, 44]), from: fromCivil(1939) };
    const world = { ...europe, id: 'world', priority: 0 } as Dataset;
    const found = applyPriorities([texas, state], [world, europe]);
    expect(found.map((r) => [r.entity, r.from, r.to])).toEqual([
      ['texas', fromCivil(1936), fromCivil(1939)],
      ['union', fromCivil(1939), fromCivil(1942)],
    ]);
  });
});

describe('a state with parts', () => {
  const piece = (entity: string, name: string, from = 1800, to = 1900): TerritoryRow => ({
    entity,
    name: { de: name, en: name },
    dataset: 'borders',
    from: fromCivil(from),
    to: fromCivil(to),
    polygons: [],
  });
  const record = (id: string, en: string) => ({ record: { id, title: { de: en, en } } });
  const atlas = {
    records: [record('state:union', 'Union'), record('state:reich', 'Reich')],
  } as unknown as Atlas;
  const parts = (rows: TerritoryRow[]) =>
    markParts(rows, atlas)
      .filter((r) => r.part)
      .map((r) => r.name.en);

  it('is one where every piece has a name of its own', () => {
    expect(parts([piece('union', 'Ohio'), piece('union', 'Texas')])).toEqual(['Ohio', 'Texas']);
  });

  it('is not one that holds other land besides its own', () => {
    expect(parts([piece('reich', 'Reich'), piece('reich', 'Ostland')])).toEqual([]);
  });

  it('is not one that once stood there as a whole, even if its record has another name', () => {
    expect(
      parts([
        piece('reich', 'Germany', 1800, 1839),
        piece('reich', 'Germany', 1839),
        piece('reich', 'Ostland', 1841),
      ]),
    ).toEqual([]);
  });

  it('is not one that only changed its name', () => {
    expect(
      parts([piece('union', 'Kingdom', 1800, 1850), piece('union', 'Republic', 1850)]),
    ).toEqual([]);
  });
});
