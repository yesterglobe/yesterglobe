import { describe, expect, it } from 'vitest';
import { outline, settle } from './houses.ts';
import { isIn, type Point, planeOf } from './plane.ts';

const block = (west: number, north: number, wide: number, high: number): Point[][] => [
  [
    [west, north],
    [west + wide, north],
    [west + wide, north + high],
    [west, north + high],
  ],
];
const blocks = [block(0, 0, 120, 60), block(130, 0, 90, 60), block(0, 75, 220, 40)];

describe('the houses of a city of which only the blocks are known', () => {
  it('places exactly as many as were counted', () => {
    for (const count of [120, 200]) expect(settle(blocks, count, [])).toHaveLength(count);
  });
  it('keeps them inside their block and off the streets', () => {
    for (const { at } of settle(blocks, 200, []))
      expect(blocks.some((rings) => isIn(rings, at))).toBe(true);
  });
  it('leaves room for a church', () => {
    const church = { at: [60, 30] as Point, facing: 90, length: 30, width: 16 };
    for (const { at } of settle(blocks, 120, [church]))
      expect(Math.abs(at[0] - 60) < 15 && Math.abs(at[1] - 30) < 8).toBe(false);
  });
  it('gives the same city every time', () => {
    expect(settle(blocks, 150, [])).toEqual(settle(blocks, 150, []));
  });
  it('puts one row along the streets where nobody counted', () => {
    const row = outline(blocks, []);
    expect(row.length).toBeGreaterThan(40);
    // The middle of a wide block stays empty.
    expect(row.some(({ at: [x, y] }) => Math.hypot(x - 60, y - 30) < 12)).toBe(false);
  });
});

describe('the flat piece of the world a fire is worked out on', () => {
  it('counts metres to the east and to the south', () => {
    const plane = planeOf([-0.0858, 51.51]);
    const [east, south] = plane([-0.0858 + 0.01, 51.51 - 0.01]);
    expect(east).toBeCloseTo(693, -1);
    expect(south).toBeCloseTo(1113, -1);
  });
  it('sees a hole in a shape', () => {
    const yard = [...block(0, 0, 100, 100), ...block(40, 40, 20, 20)];
    expect([isIn(yard, [10, 10]), isIn(yard, [50, 50]), isIn(yard, [150, 50])]).toEqual([
      true,
      false,
      false,
    ]);
  });
});
