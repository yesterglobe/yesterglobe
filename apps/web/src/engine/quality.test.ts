import { describe, expect, it } from 'vitest';
import { Quality } from './quality.ts';

const run = (quality: Quality, frames: number, seconds: number) => {
  for (let i = 0; i < frames; i++) quality.measure(seconds);
  return quality.ratio;
};

describe('quality', () => {
  it('starts sharp and stays sharp on a fast device', () => {
    expect(run(new Quality(3), 1000, 1 / 60)).toBe(2);
  });
  it('gives up pixels on a slow device, but not more than half', () => {
    expect(run(new Quality(2), 40, 1 / 20)).toBeCloseTo(1.6);
    expect(run(new Quality(2), 2000, 1 / 20)).toBe(1);
  });
  it('does not swing back to what was too much', () => {
    const quality = new Quality(2);
    run(quality, 40, 1 / 20);
    expect(run(quality, 2000, 1 / 60)).toBeCloseTo(1.6);
  });
  it('ignores a single long pause', () => {
    const quality = new Quality(2);
    run(quality, 30, 1 / 60);
    quality.measure(12);
    expect(run(quality, 30, 1 / 60)).toBe(2);
  });
});
