import type { Territory } from '@atlas/format';
import { describe, expect, it } from 'vitest';
import { giveWay, handOver } from './openhistoricalmap.ts';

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

describe('handing over an area', () => {
  const features = [
    box('small', [0, 4], '1930', '1939-10-06'),
    box('west', [-4, 0], '1930', null),
    box('east', [3, 9], '1939-10-06', null),
  ];
  const extent = (f: (typeof features)[number] | undefined) => {
    const xs = f?.geometry.coordinates.flat(2).map(([x]) => x ?? 0) ?? [];
    return [Math.min(...xs), Math.max(...xs)];
  };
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
    giveWay(features, '1', 'east');
    const xs = features[1]?.geometry.coordinates.flat(2).map(([x]) => x ?? 0) ?? [];
    expect([Math.min(...xs), Math.max(...xs)]).toEqual([0, 3]);
  });
});
