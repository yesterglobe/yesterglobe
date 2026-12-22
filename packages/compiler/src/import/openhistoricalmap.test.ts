import type { Territory } from '@atlas/format';
import { describe, expect, it } from 'vitest';
import { handOver } from './openhistoricalmap.ts';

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
  const order = { area: 'small', to: 'west', from: '1939-10-06', until: '1939-10-26', source: 'x' };

  it('gives the new owner what nobody else holds', () => {
    const [part] = handOver(features, [{ ...order, without: ['east'] }]);
    expect(part?.properties).toMatchObject({
      entity: 'west',
      from: '1939-10-06',
      to: '1939-10-26',
    });
    const xs = part?.geometry.coordinates.flat(2).map(([x]) => x ?? 0) ?? [];
    expect([Math.min(...xs), Math.max(...xs)]).toEqual([0, 3]);
  });

  it('refuses when the area did not end on that day', () => {
    expect(() => handOver(features, [{ ...order, without: [], from: '1939-10-07' }])).toThrow(
      'Cannot hand over',
    );
  });
});
