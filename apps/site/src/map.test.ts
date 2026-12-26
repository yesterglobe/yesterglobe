import type { LonLat } from '@atlas/format';
import { describe, expect, it } from 'vitest';
import {
  alongTheDateLine,
  clip,
  equalEarth,
  isBeside,
  type Point,
  simplify,
  standalone,
  stereographic,
} from './map.ts';

describe('maps', () => {
  it('puts the centre of the view into the middle and keeps north up', () => {
    const project = stereographic([20, 52]);
    const [x, y] = project(20, 52);
    expect(Math.hypot(x, y)).toBeLessThan(1e-9);
    const north = project(20, 53);
    const east = project(21, 52);
    expect(Math.sign(north[1])).toBe(Math.sign(equalEarth(0, 10)[1]));
    expect(Math.abs(north[0])).toBeLessThan(1e-9);
    expect(east[0]).toBeGreaterThan(0);
  });

  it('shows the whole world with the same area everywhere', () => {
    const area = (lat: number) => {
      const d = 0.01;
      const [x0, y0] = equalEarth(0, lat);
      const [x1] = equalEarth(d, lat);
      const [, y1] = equalEarth(0, lat + d);
      return Math.abs((x1 - x0) * (y1 - y0)) / Math.cos((lat * Math.PI) / 180);
    };
    expect(area(60) / area(0)).toBeCloseTo(1, 2);
    expect(area(-45) / area(10)).toBeCloseTo(1, 2);
  });

  it('leaves out points that nobody would see', () => {
    const line: Point[] = [
      [0, 0],
      [5, 0.1],
      [10, 0],
      [10, 10],
    ];
    expect(simplify(line, 1)).toEqual([
      [0, 0],
      [10, 0],
      [10, 10],
    ]);
    expect(simplify(line, 0.01)).toHaveLength(4);
  });

  it('cuts off what lies outside of the sheet', () => {
    const cut = clip(
      [
        [-500, 50],
        [50, 50],
        [50, 900],
        [-500, 900],
      ],
      100,
      100,
      0,
    );
    for (const [x, y] of cut) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(100);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(100);
    }
    expect(cut.length).toBeGreaterThanOrEqual(4);
  });

  it('leaves out only lines of which no part can be seen', () => {
    const across: Point[] = [
      [-50, 50],
      [150, 50],
    ];
    const beside: Point[] = [
      [-50, 50],
      [-20, 400],
      [-90, -300],
    ];
    // Both ends lie outside, but on different sides. The way between them may cross a corner.
    const corner: Point[] = [
      [-50, 50],
      [50, -50],
    ];
    expect(isBeside(across, 100, 100)).toBe(false);
    expect(isBeside(corner, 100, 100)).toBe(false);
    expect(isBeside(beside, 100, 100)).toBe(true);
    expect(clip(beside, 100, 100)).toEqual([]);
  });

  it('knows where the sea ends only because the map does', () => {
    const sea: LonLat[] = [
      [180, 40],
      [180, 10],
      [150, 5],
      [160, 45],
      [180, 40],
      [-180, 30],
      [-180, -5],
      [-120, 0],
    ];
    expect(alongTheDateLine(sea)).toEqual([
      [
        [180, 40],
        [180, 10],
      ],
      [
        [-180, 30],
        [-180, -5],
      ],
    ]);
  });

  it('carries its own style when it stands alone', () => {
    expect(standalone('<svg class="map"><g/></svg>', '')).toContain('<style>');
  });
});
