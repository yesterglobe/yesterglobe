import type { LonLat } from '@atlas/format';
import { describe, expect, it } from 'vitest';
import type { Ring } from './rings.ts';
import { landsOf, openSea } from './sea.ts';

const square = (lon: number, lat: number, size: number): Ring => [
  [lon, lat],
  [lon + size, lat],
  [lon + size, lat + size],
  [lon, lat + size],
  [lon, lat],
];
/** A long coast needs points on its way, as every drawn coast has. */
const mainland = (lon: number, lat: number): Ring => {
  const side = Array.from({ length: 21 }, (_, i) => i / 10);
  return [
    ...side.map((d): LonLat => [lon + d, lat]),
    ...side.map((d): LonLat => [lon + 2, lat + d]),
    ...side.map((d): LonLat => [lon + 2 - d, lat + 2]),
    ...side.map((d): LonLat => [lon, lat + 2 - d]),
  ];
};

describe('islands in the open sea', () => {
  const atSea = openSea([
    mainland(0, 0),
    square(2.3, 1, 0.1),
    square(10, 0, 0.1),
    square(179.9, -17, 0.05),
    mainland(-179.5, -17.5),
  ]);

  it('are small and far from every mainland', () => {
    expect(atSea([10.05, 0.05])).toBe(true);
    expect(atSea([1, 1])).toBe(false);
    expect(atSea([2.35, 1.05])).toBe(false);
  });

  it('are found even where an old outline lies beside them', () => {
    expect(atSea([10.18, 0.05])).toBe(true);
    expect(atSea([10.5, 0.05])).toBe(false);
  });

  it('have neighbours beyond the 180th meridian', () => {
    expect(atSea([179.92, -16.98])).toBe(false);
  });

  it('are holes in the sea', () => {
    const coordinates = [square(-50, -50, 100), square(10, 0, 0.1)];
    const feature = { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates } };
    const ocean = { type: 'FeatureCollection', features: [feature] } as GeoJSON.FeatureCollection;
    expect(landsOf(ocean)).toEqual([square(10, 0, 0.1)]);
  });

  it('are cut in two by the 180th meridian', () => {
    // The edge of the sea runs up one side and down the other, and walks around land on both.
    const edge: Ring = [
      [-180, -20],
      [-180, -17],
      [-179.8, -16.9],
      [-180, -16.8],
      [-180, 20],
      [0, 20],
      [180, 20],
      [180, -16.8],
      [179.9, -16.9],
      [180, -17],
      [180, -20],
      [-180, -20],
    ];
    const geometry = { type: 'Polygon', coordinates: [edge] };
    const feature = { type: 'Feature', properties: {}, geometry };
    const ocean = { type: 'FeatureCollection', features: [feature] } as GeoJSON.FeatureCollection;
    expect(landsOf(ocean)).toEqual([
      [
        [-180, -17],
        [-179.8, -16.9],
        [-180, -16.8],
        [-180, -17],
      ],
      [
        [180, -16.8],
        [179.9, -16.9],
        [180, -17],
        [180, -16.8],
      ],
    ]);
  });
});
