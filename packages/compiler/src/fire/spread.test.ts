import { describe, expect, it } from 'vitest';
import type { Point } from './plane.ts';
import { minuteAt, spread } from './spread.ts';

const square = (west: number, north: number, size: number): Point[] => [
  [west, north],
  [west + size, north],
  [west + size, north + size],
  [west, north + size],
];
const town = [square(-300, -300, 600)];

describe('how a fire spreads between places whose time is known', () => {
  const field = spread(town, [
    { at: [-200, 0], minute: 60 },
    { at: [200, 0], minute: 660 },
  ]);

  it('is at each place when the source says so', () => {
    expect(minuteAt(field, [-200, 0])).toBeCloseTo(60, -1);
    expect(minuteAt(field, [200, 0])).toBeCloseTo(660, -1);
  });
  it('gets from one to the other step by step', () => {
    const way = [-150, -50, 50, 150].map((x) => minuteAt(field, [x, 0]));
    expect(way).toEqual(way.toSorted((a, b) => a - b));
    expect(way[0]).toBeGreaterThan(60);
    expect(way.at(-1)).toBeLessThan(660);
  });
  it('never burns before the first or after the last known hour', () => {
    const burnt = field.minutes.filter((minute) => minute >= 0);
    expect(Math.min(...burnt)).toBeGreaterThanOrEqual(60);
    expect(Math.max(...burnt)).toBeLessThanOrEqual(660);
  });
  it('leaves the ground alone that did not burn', () => {
    const { west, north, step, columns, minutes } = field;
    const at = (x: number, y: number) =>
      minutes[Math.floor((y - north) / step) * columns + Math.floor((x - west) / step)] ?? -1;
    expect(at(0, 0)).toBeGreaterThan(0);
    expect(at(320, 0)).toBe(-1);
  });
});
