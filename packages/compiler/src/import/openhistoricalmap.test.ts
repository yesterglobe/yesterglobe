import type { Territory } from '@atlas/format';
import { describe, expect, it } from 'vitest';
import {
  change,
  endOf,
  giveWay,
  handOver,
  make,
  repeat,
  toleranceFor,
} from './openhistoricalmap.ts';

const box = (
  entity: string,
  [x0, x1]: [number, number],
  from: string,
  to: string | null,
): GeoJSON.Feature<GeoJSON.MultiPolygon, Territory> => ({
  type: 'Feature',
  properties: { entity, name: { de: entity, en: entity }, from, to },
  geometry: {
    type: 'MultiPolygon',
    coordinates: [
      [
        [
          [x0, 0],
          [x1, 0],
          [x1, 1],
          [x0, 1],
          [x0, 0],
        ],
      ],
    ],
  },
});

const extent = (f: ReturnType<typeof box> | undefined) => {
  const xs = f?.geometry.coordinates.flat(2).map(([x]) => x ?? 0) ?? [];
  return [Math.min(...xs), Math.max(...xs)];
};

describe('handing over an area', () => {
  const features = [
    box('small', [0, 4], '1930', '1939-10-06'),
    box('west', [-4, 0], '1930', null),
    box('east', [3, 9], '1939-10-06', null),
  ];
  const order = { area: 'small', to: 'west', from: '1939-10-06', until: '1939-10-26', source: 'x' };

  it('gives the new owner what nobody else holds', () => {
    const part = handOver(features, [{ ...order, without: ['east'] }]).at(-1);
    expect(part?.properties).toMatchObject({
      entity: 'west',
      from: '1939-10-06',
      to: '1939-10-26',
    });
    expect(extent(part)).toEqual([0, 3]);
  });

  it('refuses when the area had ended before', () => {
    expect(() => handOver(features, [{ ...order, without: [], from: '1939-10-07' }])).toThrow(
      'Cannot hand over',
    );
  });

  it('occupies a part of a country and gives it back', () => {
    const land = [box('land', [0, 4], '1930', '1950'), box('west', [-4, 0], '1930', null)];
    const occupation = { from: '1940-06-25', until: '1941-01-01', to: 'west', source: 'x' };
    const result = handOver(land, [
      { ...occupation, area: 'land', without: [], within: [-1, -1, 1, 2] },
    ]);
    const periods = result.map((f) => [
      f.properties.entity,
      f.properties.from,
      f.properties.to,
      ...extent(f),
    ]);
    expect(periods).toEqual([
      ['land', '1930', '1940-06-25', 0, 4],
      ['west', '1930', null, -4, 0],
      ['land', '1941-01-01', '1950', 0, 4],
      ['land', '1940-06-25', '1941-01-01', 1, 4],
      ['west', '1940-06-25', '1941-01-01', 0, 1],
    ]);
  });
});

describe('two states drawn over each other', () => {
  it('ends one where the other begins', () => {
    const features = [
      box('east', [3, 9], '1941-04-20', null),
      box('west', [0, 4], '1941-04-20', null),
      box('east', [2, 9], '1930', '1941-04-20'),
    ];
    for (const [i, f] of features.entries()) f.properties.source = `https://example.org/${i}`;
    giveWay(features, '1', ['east']);
    const xs = features[1]?.geometry.coordinates.flat(2).map(([x]) => x ?? 0) ?? [];
    expect([Math.min(...xs), Math.max(...xs)]).toEqual([0, 3]);
  });

  it('gives way anew whenever a neighbour changes', () => {
    const own = box('own', [0, 9], '1940', '1944');
    own.properties.source = 'https://www.openhistoricalmap.org/relation/1';
    const features = [
      own,
      box('east', [7, 12], '1941', '1943'),
      box('west', [-3, 2], '1942', null),
      box('far', [20, 22], '1939', null),
    ];
    giveWay(features, '1', ['east', 'west']);
    const slices = features
      .filter((f) => f.properties.entity === 'own')
      .map((f) => [f.properties.from, f.properties.to, ...extent(f)]);
    expect(slices).toEqual([
      ['1940', '1941', 0, 9],
      ['1941', '1942', 0, 7],
      ['1942', '1943', 2, 7],
      ['1943', '1944', 2, 9],
    ]);
  });

  it('closes a hole that is wider than the neighbour in it', () => {
    const own = box('own', [0, 9], '1940', '1944');
    own.properties.source = 'https://www.openhistoricalmap.org/relation/1';
    own.geometry.coordinates[0]?.push([
      [2, 0.2],
      [7, 0.2],
      [7, 0.8],
      [2, 0.8],
      [2, 0.2],
    ]);
    const within = box('town', [4, 5], '1939', null);
    within.geometry.coordinates = [
      [
        [
          [4, 0.4],
          [5, 0.4],
          [5, 0.6],
          [4, 0.6],
          [4, 0.4],
        ],
      ],
    ];
    const holes = (filled: boolean) => {
      const features = [structuredClone(own), within];
      giveWay(features, '1', ['town'], filled);
      const [, ...inner] = features[0]?.geometry.coordinates[0] ?? [];
      return inner.map((ring) => Math.min(...ring.map(([x]) => x ?? 0)));
    };
    expect(holes(false)).toEqual([2]);
    expect(holes(true)).toEqual([4]);
  });

  it('stays as it was when a neighbour changes far away', () => {
    const own = box('own', [0, 9], '1940', '1944');
    own.properties.source = 'https://www.openhistoricalmap.org/relation/1';
    const features = [
      own,
      box('east', [7, 12], '1939', null),
      box('east', [20, 22], '1939', '1941'),
      box('east', [20, 23], '1941', null),
    ];
    giveWay(features, '1', ['east']);
    const slices = features.filter((f) => f.properties.entity === 'own');
    expect(slices.map((f) => [f.properties.from, f.properties.to, ...extent(f)])).toEqual([
      ['1940', '1944', 0, 7],
    ]);
  });
});

describe('a border that comes back', () => {
  const old = box('land', [0, 4], '1940', '1941');
  old.properties.source = 'https://www.openhistoricalmap.org/relation/7';
  const order = { id: 7, from: '1944', to: '1945', because: 'x' };

  it('has the shape of the first time', () => {
    const [second] = repeat([old], [order]);
    expect(second?.properties).toMatchObject({ entity: 'land', from: '1944', to: '1945' });
    expect(second?.geometry).toEqual(old.geometry);
    expect(old.properties.to).toBe('1941');
  });

  it('has to be known', () => {
    expect(() => repeat([old], [{ ...order, id: 70 }])).toThrow('There is no 70');
  });
});

describe('an area put together from others', () => {
  const later = (id: number, x: [number, number]) => {
    const feature = box(`state-${id}`, x, '1949', '1990');
    feature.properties.source = `https://www.openhistoricalmap.org/relation/${id}`;
    return feature;
  };
  const features = [later(1, [0, 4]), later(2, [4, 6]), later(3, [2, 3])];
  const zone = {
    entity: { key: 'zone', de: 'Zone', en: 'Zone' },
    without: [],
    from: '1945',
    until: '1949',
    source: 'x',
    because: 'x',
  };

  it('has their shape and its own name and dates', () => {
    const [made] = make(features, [{ ...zone, of: [1, 2] }]);
    expect(made?.properties).toMatchObject({ entity: 'zone', from: '1945', to: '1949' });
    expect(extent(made)).toEqual([0, 6]);
    expect(made?.geometry.coordinates).toHaveLength(1);
  });

  it('is cut to an outline and kept off others', () => {
    const outlines = new Map([['line', box('', [1, 9], '', null).geometry.coordinates as never]]);
    const [west] = make(features, [{ ...zone, of: [1, 2], outside: 'line' }], outlines);
    expect(extent(west)).toEqual([0, 1]);
    const [east] = make(features, [{ ...zone, of: [1], within: 'line', without: [3] }], outlines);
    expect(extent(east)).toEqual([1, 4]);
    expect(east?.geometry.coordinates).toHaveLength(2);
  });

  it('needs relations and outlines that are there', () => {
    expect(() => make(features, [{ ...zone, of: [9] }])).toThrow('There is no 9');
    expect(() => make(features, [{ ...zone, of: [1], within: 'gone' }])).toThrow('gone is missing');
  });
});

describe('the end of a relation', () => {
  const starts = new Set(['1819-12-14', '1864-10-30']);

  it('is the day after its last day, when the next one begins then', () => {
    expect(endOf('1819-12-13', starts)).toBe('1819-12-14');
  });

  it('stays when the next one begins on that day, or none does', () => {
    expect(endOf('1864-10-30', starts)).toBe('1864-10-30');
    expect(endOf('1890-05-01', starts)).toBe('1890-05-01');
    expect(endOf('1787', starts)).toBe('1787');
    expect(endOf(undefined, starts)).toBeUndefined();
  });
});

describe('an area that belongs to another state for a while', () => {
  const order = { entity: 'south', from: '1861-02-08', until: '1865-05-05', source: 'x' };
  const spans = (features: ReturnType<typeof change>) =>
    features.map(({ properties: p }) => `${p.name.en} ${p.entity} ${p.from} ${p.to}`);

  it('keeps its name and comes back', () => {
    const texas = [box('texas', [0, 4], '1845-12-29', null)];
    expect(spans(change(texas, [{ ...order, areas: ['texas'] }]))).toEqual([
      'texas texas 1845-12-29 1861-02-08',
      'texas south 1861-02-08 1865-05-05',
      'texas texas 1865-05-05 null',
    ]);
  });

  it('changes its shape in between without going back', () => {
    const virginia = [
      box('virginia', [0, 4], '1846-09-07', '1863-06-20'),
      box('virginia', [2, 4], '1863-06-20', null),
    ];
    expect(spans(change(virginia, [{ ...order, areas: ['virginia'] }]))).toEqual([
      'virginia virginia 1846-09-07 1861-02-08',
      'virginia south 1861-02-08 1863-06-20',
      'virginia south 1863-06-20 1865-05-05',
      'virginia virginia 1865-05-05 null',
    ]);
  });

  it('can have another name for that time', () => {
    const strip = [box('disputed', [0, 4], '1784-05-12', '1798-04-07')];
    const name = { de: 'beansprucht', en: 'claimed' };
    const treaty = { ...order, name, from: '1795-10-27', until: '1798-04-07' };
    expect(spans(change(strip, [{ ...treaty, areas: ['disputed'] }]))).toEqual([
      'disputed disputed 1784-05-12 1795-10-27',
      'claimed south 1795-10-27 1798-04-07',
    ]);
  });

  it('has to be there', () => {
    expect(() => change([], [{ ...order, areas: ['texas'] }])).toThrow('no texas');
  });
});

describe('how exact a border is', () => {
  const config = {
    toleranceDegrees: 0.01,
    fine: [
      {
        bbox: [13, 52.3, 13.8, 52.7] as [number, number, number, number],
        toleranceDegrees: 0.0003,
        because: 'a city',
      },
    ],
  };

  it('is finer around a city that is seen from close by', () => {
    const inside: [number, number][] = [
      [13.1, 52.4],
      [13.4, 52.5],
    ];
    expect(toleranceFor(inside, config)).toBe(0.0003);
  });

  it('stays as it is for a line that leads out of it', () => {
    const across: [number, number][] = [
      [13.4, 52.5],
      [14.2, 52.5],
    ];
    expect(toleranceFor(across, config)).toBe(0.01);
  });
});
