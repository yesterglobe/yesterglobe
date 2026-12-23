import { describe, expect, it } from 'vitest';
import { insideOf, type Polygon, pointInPolygon } from './rings.ts';

describe('points of a grid', () => {
  it('lie in a polygon with a hole exactly where each of them does alone', () => {
    const polygon: Polygon = [
      [
        [0, 0],
        [10, 1],
        [8, 9],
        [4, 5],
        [1, 10],
        [0, 0],
      ],
      [
        [3, 2],
        [6, 2],
        [6, 4],
        [3, 3],
        [3, 2],
      ],
    ];
    const inside = insideOf(polygon);
    for (let x = -1; x < 11; x += 0.25)
      for (let y = -1; y < 11; y += 0.25)
        expect([x, y, inside([x, y])]).toEqual([x, y, pointInPolygon([x, y], polygon)]);
  });
});
