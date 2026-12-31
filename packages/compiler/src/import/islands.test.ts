import { describe, expect, it } from 'vitest';
import type { Ring } from '../geo/rings.ts';
import { drawIslands, type IslandConfig } from './islands.ts';

const island = (lon: number, lat: number): Ring => [
  [lon, lat],
  [lon + 0.1, lat],
  [lon + 0.1, lat + 0.1],
  [lon, lat],
];
const source = 'https://example.org/islands';
const config = (more: Partial<IslandConfig['islands'][string]> = {}) => ({
  holders: {
    tonga: { de: 'Tonga', en: 'Tonga', wikidata: 'Q678' },
    samoa: { de: 'Samoa', en: 'Samoa' },
  },
  islands: {
    tonga: {
      boxes: [[-176, -22, -173, -15] as [number, number, number, number]],
      held: [{ from: '1845-12-04', by: 'tonga', source, locator: 'Introduction' }],
    },
    samoa: {
      boxes: [[-173, -15, -171, -13] as [number, number, number, number]],
      held: [
        { from: '1889', by: 'samoa', source, locator: 'Introduction' },
        { from: '1900-03-01', by: null, source, locator: 'Introduction' },
        { from: '1962-01-01', by: 'samoa', source, locator: 'Introduction' },
      ],
      ...more,
    },
  },
});
const lands = [island(-175, -21), island(-174, -18), island(-172, -14), island(20, 20)];

describe('islands and those who held them', () => {
  const { features } = drawIslands(config(), lands);

  it('lie together in groups', () => {
    expect(features[0]?.properties).toEqual({
      entity: 'tonga',
      name: { de: 'Tonga', en: 'Tonga' },
      from: '1845-12-04',
      to: null,
      wikidata: 'Q678',
      source,
    });
    expect(features[0]?.geometry.coordinates).toHaveLength(2);
  });

  it('are held until the next one takes them, and sometimes by nobody', () => {
    const times = features.slice(1).map(({ properties: { from, to } }) => [from, to]);
    expect(times).toEqual([
      ['1889', '1900-03-01'],
      ['1962-01-01', null],
    ]);
  });

  it('belong to one group only', () => {
    const boxes: [number, number, number, number][] = [[-176, -22, -171, -13]];
    expect(() => drawIslands(config({ boxes }), lands)).toThrow('belongs to tonga and to samoa');
  });

  it('must be there, and the days in order', () => {
    const boxes: [number, number, number, number][] = [[0, 0, 1, 1]];
    expect(() => drawIslands(config({ boxes }), lands)).toThrow('no island in 0, 0, 1, 1');
    const held = ['1900', '1889'].map((from) => ({ from, by: 'samoa', source, locator: '' }));
    expect(() => drawIslands(config({ held }), lands)).toThrow('1889 does not come after 1900');
  });

  it('are shared by two where a line is drawn', () => {
    const box: [number, number, number, number] = [-176, -22, -174.5, -20];
    const half = (south: number, north: number, by: string) => ({
      boxes: [box],
      within: [
        [-176, south],
        [-174, south],
        [-174, north],
        [-176, north],
      ] as [number, number][],
      held: [{ from: '1648', by, source, locator: 'Treaty' }],
    });
    const { holders } = config();
    const parts = drawIslands(
      {
        holders,
        islands: { north: half(-20.95, -20, 'tonga'), south: half(-22, -20.95, 'samoa') },
      },
      lands,
    ).features.map((f) => f.geometry.coordinates.flat(2).map(([, lat = 0]) => lat));
    expect(Math.min(...(parts[0] ?? []))).toBe(-20.95);
    expect(Math.max(...(parts[1] ?? []))).toBe(-20.95);
    // Without a line, nobody shares.
    const { within: _, ...all } = half(0, 0, 'samoa');
    expect(() =>
      drawIslands({ holders, islands: { north: half(-20.95, -20, 'tonga'), south: all } }, lands),
    ).toThrow('belongs to north and to south');
  });
});
