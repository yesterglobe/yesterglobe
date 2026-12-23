import { describe, expect, test } from 'vitest';
import { cutPolygon, splitPolygon } from './cut.ts';
import { type Polygon, pointInPolygon, type Ring, ringArea } from './rings.ts';

const box = (west: number, south: number, east: number, north: number): Ring => [
  [west, south],
  [east, south],
  [east, north],
  [west, north],
  [west, south],
];

const area = (polygons: Polygon[]) =>
  polygons.reduce(
    (sum, [outer = [], ...holes]) =>
      sum + Math.abs(ringArea(outer)) - holes.reduce((h, ring) => h + Math.abs(ringArea(ring)), 0),
    0,
  );

describe('cutting a polygon', () => {
  test('gives two halves that share the cut', () => {
    const [west, east] = cutPolygon([box(0, 0, 10, 10)], 0, 4);
    expect(area(west)).toBe(40);
    expect(area(east)).toBe(60);
  });

  test('keeps an island on its side and opens one that the cut runs through', () => {
    const sea: Polygon = [box(0, 0, 10, 10), box(1, 1, 2, 2).reverse(), box(4, 4, 6, 6).reverse()];
    const [west, east] = cutPolygon(sea, 0, 5);
    expect(west.map((p) => p.length)).toEqual([2]);
    expect(east.map((p) => p.length)).toEqual([1]);
    expect(area(west)).toBe(47);
    expect(area(east)).toBe(48);
  });

  test('separates two seas that only met beyond the cut', () => {
    const horseshoe: Ring = [
      [0, 0],
      [10, 0],
      [10, 10],
      [7, 10],
      [7, 3],
      [3, 3],
      [3, 10],
      [0, 10],
      [0, 0],
    ];
    const [south, north] = cutPolygon([horseshoe], 1, 5);
    expect(south).toHaveLength(1);
    expect(north).toHaveLength(2);
    expect(area(north)).toBe(30);
  });

  test('works when the cut runs through corners and along edges', () => {
    const sea: Polygon = [box(0, 0, 10, 10), box(5, 2, 7, 4).reverse(), box(3, 6, 5, 8).reverse()];
    const [west, east] = cutPolygon(sea, 0, 5);
    expect(area(west)).toBe(46);
    expect(area(east)).toBe(46);
  });

  test('keeps an island whose tip touches the cut from beyond', () => {
    const island: Ring = [
      [5, 5],
      [3, 6],
      [3, 4],
      [5, 5],
    ];
    for (const ring of [island, [...island].reverse()]) {
      const outline = box(0, 0, 10, 10);
      const sea = [ringArea(ring) > 0 ? outline.reverse() : outline, ring];
      const [west, east] = cutPolygon(sea, 0, 5);
      expect(area(west)).toBe(48);
      expect(area(east)).toBe(50);
    }
  });

  test('keeps an island that touches the coast', () => {
    const island: Ring = [
      [0, 5],
      [2, 6],
      [2, 4],
      [0, 5],
    ];
    for (const from of [0, 1, 2]) {
      const ring = [...island.slice(from, -1), ...island.slice(0, from + 1)];
      const [west] = cutPolygon([box(0, 0, 10, 10), ring], 0, 5);
      expect(area(west)).toBe(48);
    }
  });
});

test('a sea in small pieces is the same sea', () => {
  // A coast with many bays and forty islands.
  const coast: Ring = Array.from({ length: 720 }, (_, i) => {
    const angle = (i / 720) * 2 * Math.PI;
    const reach = 60 + 12 * Math.sin(angle * 23);
    return [reach * 2 * Math.cos(angle), reach * Math.sin(angle)];
  });
  coast.push(coast[0] as Ring[number]);
  const islands = Array.from({ length: 40 }, (_, i) => {
    const [x, y] = [((i % 8) - 4) * 11, (Math.floor(i / 8) - 2) * 14];
    return box(x, y, x + 5, y + 6).reverse();
  });
  const sea: Polygon = [coast, ...islands];
  const pieces = splitPolygon(sea, 60);

  expect(pieces.length).toBeGreaterThan(10);
  expect(Math.max(...pieces.map((p) => p.flat().length))).toBeLessThanOrEqual(60);
  expect(area(pieces)).toBeCloseTo(area([sea]), 1);
  for (let lon = -143.3; lon < 144; lon += 7.7) {
    for (let lat = -71.9; lat < 72; lat += 5.3) {
      const here = pieces.filter((piece) => pointInPolygon([lon, lat], piece)).length;
      expect(here).toBe(pointInPolygon([lon, lat], sea) ? 1 : 0);
    }
  }
});
