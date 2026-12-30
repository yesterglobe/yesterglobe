import type { LonLat } from '@atlas/format';
import type { Borders } from '@atlas/store';
import { describe, expect, it } from 'vitest';
import {
  alongTheDateLine,
  Cartographer,
  clip,
  equalEarth,
  isBeside,
  type Point,
  simplify,
  standalone,
  stereographic,
} from './map.ts';

/** How many lines of a drawn outline lie to the right of a point. */
function crossed(d: string, x: number, y: number): number {
  let count = 0;
  for (const [, x0, y0, steps = ''] of d.matchAll(/M(-?\d+) (-?\d+)l([^z]*)z/g)) {
    const start: Point = [Number(x0), Number(y0)];
    const numbers = [...steps.matchAll(/-?\d+/g)].map(Number);
    const ring: Point[] = [start];
    let [px, py] = start;
    for (let i = 0; i < numbers.length; i += 2) {
      px += numbers[i] ?? 0;
      py += numbers[i + 1] ?? 0;
      ring.push([px, py]);
    }
    let [ax, ay] = ring.at(-1) ?? start;
    for (const [bx, by] of ring) {
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) count++;
      [ax, ay] = [bx, by];
    }
  }
  return count;
}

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

  it('keeps land and sea apart, whatever lies on the other side of the globe', () => {
    const borders = { at: () => [] } as unknown as Borders;
    const island = (lon: number, lat: number): LonLat[] => [
      [lon - 5, lat - 5],
      [lon - 5, lat + 5],
      [lon + 5, lat + 5],
      [lon + 5, lat - 5],
      [lon - 5, lat - 5],
    ];
    // At the date line an island comes to the edge, as Fiji does, and there the corners lie close.
    const world: LonLat[] = [
      [-180, -90],
      [180, -90],
      [180, -16.79],
      [180, -16.54],
      [179, -16.54],
      [179, -16.49],
      [180, -16.49],
      [180, 90],
      [-180, 90],
      [-180, -16.49],
      [-180, -16.54],
      [-180, -16.79],
      [-180, -90],
    ];
    for (const [lon, lat, reach] of [
      [0, 48.8, 300],
      [0, 16.75, 2400],
      [0, 48.8, 5200],
      [-0.01, 60, 5200],
      [0.3, 48.8, 2400],
      // Exactly opposite runs the western coast of the second island.
      [30, 20, 2400],
      [-70, 20, 2400],
      [174, -41, 1500],
    ] as const) {
      const maps = new Cartographer(borders, [world, island(lon, lat), island(-145, -20)]);
      const isSea = (at: LonLat) => {
        const svg = maps.around(at, reach, 0, 'en', 'A map');
        const [, d = ''] = /<path class="sea" d="([^"]*)"/.exec(svg) ?? [];
        // Whoever crosses an odd number of outlines on the way out is in the sea. The sheet is one, too.
        const frame = d.startsWith('M-10 -10H') ? 1 : 0;
        return (frame + crossed(d, 4811, 2707)) % 2 === 1;
      };
      expect(isSea([lon, lat]), `${lon} ${lat} up to ${reach}`).toBe(false);
      expect(isSea([lon, lat - 30]), `${lon} ${lat - 30} up to ${reach}`).toBe(true);
    }
  });

  it('writes the name of an island state on the water, not on its islands', () => {
    const places: LonLat[] = [
      [-172, -13.6],
      [-171.7, -13.9],
    ];
    const ring = (part: number) => {
      const [lon, lat] = places[part] ?? [0, 0];
      return Float64Array.of(lon, lat, lon + 0.1, lat, lon, lat + 0.1, lon, lat);
    };
    const samoa = { key: 'samoa', name: { de: 'Samoa', en: 'Samoa' }, color: '#c96', priority: 0 };
    const named = (atSea: boolean) => {
      const borders = {
        at: () => [{ entity: samoa, area: 20, parts: [0, 1] }],
        pole: (part: number) => places[part],
        rings: (part: number) => [Int32Array.of(part)],
        arc: ring,
        area: () => 10,
        atSea: () => atSea,
      } as unknown as Borders;
      const maps = new Cartographer(borders, []);
      const svg = maps.around([-168, -13.6], 1500, 0, 'en', 'A map');
      return [...svg.matchAll(/<text x="(\d+)" y="(\d+)"[^>]*>Samoa</g)].map((m) => Number(m[2]));
    };
    const [y = 0, ...more] = named(true);
    expect(more).toEqual([]);
    // Ten units are a pixel, and the islands lie at the height of the middle, 270.
    expect(y).toBeGreaterThan(2800);
    expect(y).toBeLessThan(3200);
    // On land the name has to fit between the borders.
    expect(named(false)).toEqual([]);
  });

  it('carries its own style when it stands alone', () => {
    expect(standalone('<svg class="map"><g/></svg>', '')).toContain('<style>');
  });
});
