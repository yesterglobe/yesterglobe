import { describe, expect, it } from 'vitest';
import { Quality } from './quality.ts';

const move = (quality: Quality, frames: number, seconds: number, screen = 2) => {
  for (let i = 0; i < frames; i++) quality.measure(seconds, true, screen);
  return quality.ratio;
};
const rest = (quality: Quality, seconds: number, screen = 2) => {
  for (let t = 0; t < seconds; t += 0.05) quality.measure(0.05, false, screen);
  return quality.ratio;
};

describe('quality', () => {
  it('starts sharp and stays sharp on a fast device', () => {
    expect(move(new Quality(3), 1000, 1 / 60, 3)).toBe(2);
  });
  it('gives up spare pixels of a dense screen while a slow device moves', () => {
    expect(move(new Quality(2), 40, 1 / 20)).toBeCloseTo(1.6);
    expect(move(new Quality(2), 2000, 1 / 20)).toBe(1);
  });
  it('never blurs a screen that has no pixels to spare', () => {
    expect(move(new Quality(1), 2000, 1 / 20, 1)).toBe(1);
    expect(move(new Quality(0.8), 2000, 1 / 20, 0.8)).toBe(0.8);
  });
  it('goes below the pixels of the screen where no names are in the picture', () => {
    expect(move(new Quality(1, 0.6), 2000, 1 / 20, 1)).toBe(0.6);
    expect(move(new Quality(2, 0.6), 2000, 1 / 20)).toBe(0.6);
  });
  it('is sharp again as soon as the picture rests', () => {
    const quality = new Quality(2);
    move(quality, 2000, 1 / 20);
    expect(rest(quality, 0.2)).toBe(1);
    expect(rest(quality, 0.5)).toBe(2);
    expect(move(quality, 1, 1 / 20)).toBe(1);
  });
  it('waits longer after every failure before it tries more pixels', () => {
    const quality = new Quality(2);
    move(quality, 40, 1 / 20);
    expect(move(quality, 500, 1 / 60)).toBeCloseTo(1.6);
    expect(move(quality, 101, 1 / 60)).toBe(2);
    move(quality, 40, 1 / 20);
    expect(move(quality, 1100, 1 / 60)).toBeCloseTo(1.6);
  });
  it('follows a window that moves to another screen', () => {
    const quality = new Quality(1);
    expect(rest(quality, 0.5, 2)).toBe(2);
    expect(move(quality, 1, 1 / 60, 1.25)).toBe(1.25);
  });
  it('ignores a single long pause', () => {
    const quality = new Quality(2);
    move(quality, 30, 1 / 60);
    quality.measure(12, true, 2);
    expect(move(quality, 30, 1 / 60)).toBe(2);
  });
});
