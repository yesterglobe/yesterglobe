import { fromCivil } from '@atlas/chronology';
import { describe, expect, it } from 'vitest';
import { spanOf } from '../engine/window.ts';
import { Navigator } from './navigator.ts';

const extent = { start: fromCivil(-3399), end: fromCivil(2027) };
const war = { start: fromCivil(1939, 9), end: fromCivil(1945, 9) };
const rome = { start: fromCivil(-752), end: fromCivil(476) };

describe('the frame on the strip of all history', () => {
  it('is wide enough for a finger, even around two days', () => {
    const day = { start: fromCivil(1944, 6, 6), end: fromCivil(1944, 6, 8) };
    expect(new Navigator(day, extent, 330).width).toBeGreaterThan(14);
    expect(new Navigator(war, extent, 330).width).toBeGreaterThan(36);
  });

  it('fills the strip when all of history is shown', () => {
    const frame = new Navigator(extent, extent, 1200);
    expect([frame.x, frame.end]).toEqual([0, 1200]);
  });

  it.each([
    ['a war', war],
    ['an empire before our era', rome],
    ['the first years', { start: extent.start, end: extent.start + 3000 }],
    ['the last years', { start: extent.end - 3000, end: extent.end }],
  ])('stays on the strip and finds every date again: %s', (_, window) => {
    const frame = new Navigator(window, extent, 1200);
    expect(frame.x).toBeGreaterThanOrEqual(0);
    expect(frame.end).toBeLessThanOrEqual(1200 + 1e-9);
    for (const x of [0, 300, frame.x + 1, frame.end - 1, 900, 1200])
      expect(frame.xOf(frame.timeAt(x))).toBeCloseTo(x, 4);
  });

  it('moves with the hand and keeps its length', () => {
    const moved = new Navigator(war, extent, 1200).moved(400);
    expect(spanOf(moved)).toBeCloseTo(spanOf(war), 6);
    expect(new Navigator(moved, extent, 1200).x).toBeCloseTo(400, 6);
  });

  it.each(['start', 'end'] as const)('changes the %s alone, as far as the hand moves', (edge) => {
    const frame = new Navigator(rome, extent, 1200);
    const other = edge === 'start' ? 'end' : 'start';
    for (const by of [-60, -8, 8, 60]) {
      const pulled = frame.stretched(edge, (edge === 'start' ? frame.x : frame.end) + by);
      expect(pulled[other]).toBe(rome[other]);
      const wider = edge === 'start' ? -by : by;
      expect(new Navigator(pulled, extent, 1200).width - frame.width).toBeCloseTo(wider, 4);
    }
  });

  it('reaches both ends of history', () => {
    const frame = new Navigator(war, extent, 330);
    expect(frame.stretched('start', 0).start).toBeCloseTo(extent.start, 6);
    expect(frame.stretched('end', 330).end).toBeCloseTo(extent.end, 6);
  });

  it('can be made longer and shorter by hand, however short it is', () => {
    const month = { start: fromCivil(1939, 9), end: fromCivil(1939, 10) };
    const frame = new Navigator(month, extent, 330);
    const longer = spanOf(frame.stretched('end', frame.end + 3));
    const shorter = spanOf(frame.stretched('end', frame.end - 3));
    expect(longer).toBeGreaterThan(30 * 1.5);
    expect(longer).toBeLessThan(30 * 4);
    expect(shorter).toBeLessThan(30 / 1.5);
  });

  it('can slip out of its place without leaving the strip', () => {
    const at = (slip: number) => new Navigator(war, extent, 330, slip);
    expect(at(-20).x).toBeCloseTo(at(0).x - 20, 6);
    expect(at(500).end).toBeCloseTo(330, 6);
  });
});
