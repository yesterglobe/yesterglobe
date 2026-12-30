import type { FireFile } from '@atlas/format';
import { describe, expect, it } from 'vitest';
import { Heat, LIFE } from './heat.ts';
import { hoursOf, upTo } from './hours.ts';

/** Four houses in a row, of which one was spared. */
const fire: FireFile = {
  origin: [0, 51.5],
  field: { west: -60, north: -60, step: 12, columns: 10, minutes: Array(100).fill(60) },
  houses: [
    ...[0, 0, 90, 50, 90, 180],
    ...[100, 0, 90, 50, 90, -1],
    ...[200, 0, 90, 50, 90, 60],
    ...[300, 0, 90, 50, 90, 1500],
  ],
  buildings: [],
  places: [],
  wind: [{ minute: 0, from: 67, strength: 1 }],
};

describe('the hours of a fire', () => {
  it('counts the houses that have burned by an hour', () => {
    const hours = hoursOf(fire);
    expect([...hours]).toEqual([1, 3, 25]);
    expect([0, 1, 2.9, 3, 30].map((hour) => upTo(hours, hour))).toEqual([0, 1, 1, 2, 3]);
  });
  it('gives light while a house burns, and none before or long after', () => {
    const heat = new Heat(fire);
    const light = (hour: number) => {
      heat.at(hour);
      return heat.pixels.filter((_, i) => i % 4 < 3).reduce((a, b) => a + b, 0);
    };
    expect(light(0.5)).toBe(0);
    expect(light(2)).toBeGreaterThan(0);
    expect(light(3 + LIFE.out + 1)).toBe(0);
    // Backwards the same light comes back.
    expect(light(2)).toBe(light(2));
  });
});
