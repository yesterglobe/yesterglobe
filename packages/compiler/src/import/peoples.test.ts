import type { LonLat } from '@atlas/format';
import { describe, expect, it } from 'vitest';
import type { Polygon } from '../geo/rings.ts';
import { coastIn, courseOf, drawPeoples, type PeoplesConfig } from './peoples.ts';

const river = (name: string | null, ...lines: LonLat[][]): GeoJSON.Feature => ({
  type: 'Feature',
  properties: { name },
  geometry: { type: 'MultiLineString', coordinates: lines },
});
const rivers: GeoJSON.FeatureCollection = {
  type: 'FeatureCollection',
  features: [
    river('Rhein', [
      [5, 0],
      [5, 1],
      [5.3, 2],
    ]),
    // The same river has another name behind the border, and none in between.
    river(null, [
      [5.3, 2.01],
      [5, 3],
    ]),
    river('Rhin', [
      [5, 3],
      [5, 4],
      [5, 5],
    ]),
    river('Elsewhere', [
      [20, 0],
      [20, 5],
    ]),
  ],
};
/** One land from 0 to 10 in both directions, and a rock beside it. */
const coast: Polygon[] = [
  [
    [
      [0, 0],
      [10, 0],
      [10, 5],
      [0, 5],
      [0, 0],
    ],
  ],
  [
    [
      [-0.3, 1],
      [-0.29, 1],
      [-0.29, 1.01],
      [-0.3, 1],
    ],
  ],
];
const said = {
  source: 'https://example.org/strabo',
  locator: '4.1',
  says: 'The river parts them.',
};
const names = ['Rhein', '', 'Rhin'];

type Config = Pick<PeoplesConfig, 'edges' | 'peoples' | 'toleranceDegrees'>;
const people = (ring: string[], from = '-0099', to = '-0050') => ({
  de: 'Volk',
  en: 'People',
  held: [{ from, to, ring, source: said.source, locator: '1', because: 'Rome came.' }],
});
const config: Config = {
  toleranceDegrees: 0.01,
  edges: {
    river: { river: names, from: [5, 0], to: [5, 5], ...said },
    west: {
      sea: [
        [5, 5.2],
        [-1, 5.2],
        [-1, -0.2],
        [5, -0.2],
      ],
    },
    east: {
      sea: [
        [5, 5.2],
        [11, 5.2],
        [11, -0.2],
        [5, -0.2],
      ],
    },
  },
  peoples: { gauls: people(['river', 'west']), germani: people(['river', 'east'], '-0199') },
};

describe('the land of a people', () => {
  it('ends at the river its source names, and at the coast', () => {
    const { features } = drawPeoples(config, rivers, coast);
    expect(features[0]?.properties).toEqual({
      entity: 'people:gauls',
      name: { de: 'Volk', en: 'People' },
      from: '-0099',
      to: '-0050',
      source: said.source,
    });
    // The rock beside the coast is too small to be kept.
    expect(features[0]?.geometry.coordinates).toHaveLength(1);
    const points = features[0]?.geometry.coordinates[0]?.[0] ?? [];
    expect(Math.min(...points.map(([lon = 0]) => lon))).toBe(0);
    expect(Math.max(...points.map(([lon = 0]) => lon))).toBe(5.3);
  });

  it('touches that of its neighbour without a gap', () => {
    const { features } = drawPeoples(config, rivers, coast);
    const [gauls = [], germani = []] = features.map((f) =>
      (f.geometry.coordinates[0]?.[0] ?? []).filter(([lon = 0, lat = 0]) => {
        // What is left of a corner of the map or of the coast is the river.
        return lon >= 5 && lon < 6 && lat >= 0 && lat <= 5;
      }),
    );
    expect(new Set(gauls.map(String))).toEqual(new Set(germani.map(String)));
    expect(new Set(gauls.map(String)).size).toBeGreaterThan(4);
  });

  it('needs edges that meet', () => {
    const edges = {
      ...config.edges,
      west: {
        sea: [
          [4, 5.2],
          [-1, 5],
          [5, -0.2],
        ] as LonLat[],
      },
    };
    expect(() => drawPeoples({ ...config, edges }, rivers, coast)).toThrow(
      /gauls: river ends .* degrees away from where west begins/,
    );
  });

  it('knows every edge it names, and every edge belongs to a land', () => {
    const { gauls } = config.peoples;
    if (!gauls) throw new Error('The example has lost its people');
    expect(() => drawPeoples({ ...config, peoples: { gauls } }, rivers, coast)).toThrow(
      'Edges of no land: east',
    );
    const peoples = { gauls: people(['river', 'alps']) };
    expect(() => drawPeoples({ ...config, peoples }, rivers, coast)).toThrow('no edge alps');
  });

  it('does not end before it begins', () => {
    const peoples = {
      gauls: people(['river', 'west'], '-0050', '-0099'),
      germani: people(['river', 'east']),
    };
    expect(() => drawPeoples({ ...config, peoples }, rivers, coast)).toThrow(
      'gauls: -0099 does not come after -0050',
    );
  });
});

describe('the course of a river', () => {
  it('goes on where the source changes its name, and runs in both directions', () => {
    const down = courseOf(rivers, names, [5.1, 0], [5, 4]);
    expect(down).toEqual([
      [5, 0],
      [5, 1],
      [5.3, 2],
      [5.3, 2.01],
      [5, 3],
      [5, 4],
    ]);
    expect(courseOf(rivers, names, [5, 4], [5, 0])).toEqual([...down].reverse());
  });

  it('does not reach places far away from it, nor across a piece that is missing', () => {
    expect(() => courseOf(rivers, names, [7, 0], [5, 4])).toThrow('degrees away from Rhein');
    expect(() => courseOf(rivers, ['Rhein', 'Rhin'], [5, 0], [5, 4])).toThrow('is broken between');
    expect(() => courseOf(rivers, ['Styx'], [5, 0], [5, 4])).toThrow('There is no river Styx');
  });
});

it('only the coast in the box is kept', () => {
  const edge = coast[0]?.[0] ?? [];
  const frame: LonLat[] = [
    [-20, -20],
    [20, -20],
    [20, 20],
    [-20, 20],
    [-20, -20],
  ];
  const ocean: GeoJSON.FeatureCollection = {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: null,
        geometry: { type: 'Polygon', coordinates: [frame, edge] },
      },
    ],
  };
  const lands = coastIn(ocean, [2, 1, 6, 9]);
  const points = lands.flat(2);
  expect(points.every(([lon, lat]) => lon >= 2 && lon <= 6 && lat >= 1 && lat <= 5)).toBe(true);
  expect(lands).toHaveLength(1);
});
