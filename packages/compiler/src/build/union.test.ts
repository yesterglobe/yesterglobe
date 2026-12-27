import type { LonLat } from '@atlas/format';
import { describe, expect, it } from 'vitest';
import { type Polygon, ringArea } from '../geo/rings.ts';
import { unite, without } from './union.ts';

/** The middle of the box around a ring, inside for every shape below. */
const middle = ([ring = []]: Polygon): LonLat => {
  const [xs, ys] = [ring.map(([x]) => x), ring.map(([, y]) => y)];
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
};
const areas = (whole: { polygon: Polygon }[]) =>
  whole.map(({ polygon }) => polygon.map((ring) => Math.abs(ringArea(ring))));

describe('the whole of a divided state', () => {
  // Two squares side by side: 0 is the left half of the edge, 1 the border between, 2 the right half.
  const arcs: LonLat[][] = [
    [
      [1, 0],
      [0, 0],
      [0, 1],
      [1, 1],
    ],
    [
      [1, 1],
      [1, 0],
    ],
    [
      [1, 1],
      [2, 1],
      [2, 0],
      [1, 0],
    ],
  ];
  const left = {
    rings: [[0, 1]],
    polygon: [
      [
        [1, 0],
        [0, 0],
        [0, 1],
        [1, 1],
        [1, 0],
      ],
    ] as Polygon,
  };
  const right = {
    rings: [[2, ~1]],
    polygon: [
      [
        [1, 1],
        [2, 1],
        [2, 0],
        [1, 0],
        [1, 1],
      ],
    ] as Polygon,
  };

  it('loses the border between two parts', () => {
    const whole = unite([left, right], arcs, middle);
    expect(whole.map((w) => w.rings)).toEqual([[[0, 2]]]);
    expect(areas(whole)).toEqual([[2]]);
  });

  it('is the part itself when there is only one', () => {
    expect(areas(unite([left], arcs, middle))).toEqual([[1]]);
  });

  const box = (a: number, b: number): LonLat[] => [
    [a, a],
    [b, a],
    [b, b],
    [a, b],
    [a, a],
  ];
  const lake = [box(0, 9), box(4, 5), box(12, 13)];
  const around = { rings: [[0], [1]], polygon: [box(0, 9), box(4, 5)] };

  it('keeps a hole that no part fills, and an island', () => {
    const island = { rings: [[2]], polygon: [box(12, 13)] };
    // The middle of the big square lies in the hole, so ask for a point beside it.
    const beside = (p: Polygon): LonLat =>
      p[0] === undefined ? [0, 0] : [(p[0][0]?.[0] ?? 0) + 0.5, (p[0][0]?.[1] ?? 0) + 0.5];
    expect(areas(unite([around, island], lake, beside))).toEqual([[81, 1], [1]]);
  });

  it('has no line around an area that two parts claim', () => {
    const large = { rings: [[0]], polygon: [box(0, 9)] };
    const claim = { rings: [[1]], polygon: [box(4, 5)] };
    const beside = (p: Polygon): LonLat => [
      (p[0]?.[0]?.[0] ?? 0) + 0.5,
      (p[0]?.[0]?.[1] ?? 0) + 0.5,
    ];
    expect(areas(unite([large, claim], lake, beside))).toEqual([[81]]);
  });
});

describe('a polygon without the land of another', () => {
  const ring = (...points: LonLat[]): Polygon => [[...points, points[0] ?? [0, 0]]];
  const sizes = (pieces: Polygon[]) =>
    pieces.map((p) => Math.abs(ringArea(p[0] ?? []))).sort((a, b) => b - a);
  const empire = ring([0, 0], [10, 0], [20, 0], [20, 10], [10, 10], [0, 10]);
  const east = ring([10, 0], [20, 0], [20, 10], [10, 10]);

  it('ends at the border of that land', () => {
    expect(sizes(without(empire, [east], 1, middle))).toEqual([100]);
    expect(sizes(without(empire, [empire], 1, middle))).toEqual([]);
  });

  it('falls apart where the land lay between two pieces', () => {
    const long = ring([0, 0], [10, 0], [20, 0], [30, 0], [30, 5], [20, 5], [10, 5], [0, 5]);
    const gap = ring([10, 0], [20, 0], [20, 5], [10, 5]);
    expect(sizes(without(long, [gap], 1, middle))).toEqual([50, 50]);
  });

  it('is closed even where the two pictures of a coast cross each other', () => {
    const coast: LonLat[] = [
      [20, 0],
      [20.2, 2],
      [19.8, 5],
      [20.2, 8],
      [20, 10],
    ];
    const other: LonLat[] = [
      [20, 0],
      [19.8, 2],
      [20.2, 5],
      [19.8, 8],
      [20, 10],
    ];
    const whole = ring([0, 0], [10, 0], ...coast, [10, 10], [0, 10]);
    const land = ring([10, 0], ...other, [10, 10]);
    const [rest, ...more] = without(whole, [land], 3, middle);
    expect(more).toEqual([]);
    expect(rest?.[0]?.at(-1)).toEqual(rest?.[0]?.[0]);
    expect(Math.abs(ringArea(rest?.[0] ?? []))).toBeCloseTo(100, 0);
  });

  it('keeps two pieces apart that touch in one point', () => {
    const block = ring([0, 0], [10, 0], [20, 0], [20, 10], [20, 20], [10, 20], [0, 20], [0, 10]);
    const corners = [
      ring([0, 0], [10, 0], [10, 10], [0, 10]),
      ring([10, 10], [20, 10], [20, 20], [10, 20]),
    ];
    expect(sizes(without(block, corners, 1, middle))).toEqual([100, 100]);
  });
});
