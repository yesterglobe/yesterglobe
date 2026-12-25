import { fromCivil } from '@atlas/chronology';
import { describe, expect, it } from 'vitest';
import { ABOARD, between, fit, nextSpan, SHORTEST, spanOf, zoomed } from './window.ts';

const extent = { start: fromCivil(-3399), end: fromCivil(2027) };
const caesar = fromCivil(-43, 3, 15);

describe('the window of the timeline', () => {
  it('stays as it is inside of history', () => {
    const window = { start: fromCivil(-99), end: fromCivil(15) };
    expect(fit(window, extent)).toEqual(window);
  });

  it('never leaves history, however short it is', () => {
    const late = fit({ start: fromCivil(2030), end: fromCivil(2031) }, extent);
    expect(spanOf(late)).toBeCloseTo(365, 5);
    expect(late.end).toBeLessThan(extent.end + 10);
    const early = fit({ start: fromCivil(-4000), end: fromCivil(-3990) }, extent);
    expect(early.start).toBeGreaterThan(extent.start - 100);
  });

  it('holds all of history, and not less than an evening', () => {
    const all = fit({ start: -1e9, end: 1e9 }, extent);
    expect(all.start).toBeLessThan(extent.start);
    expect(all.end).toBeGreaterThan(extent.end);
    const late = fit({ start: fromCivil(1), end: fromCivil(1 + 5427) }, extent);
    expect(late.start).toBeLessThanOrEqual(extent.start);
    expect(spanOf(fit({ start: caesar, end: caesar }, extent))).toBe(SHORTEST);
  });

  it('gets down to minutes on board of a voyage', () => {
    expect(spanOf(fit({ start: caesar, end: caesar }, extent, ABOARD))).toBeCloseTo(ABOARD);
    expect(nextSpan(ABOARD * 2, 'in', ABOARD)).toBe(ABOARD);
    expect(nextSpan(ABOARD * 2, 'in')).toBe(SHORTEST);
  });

  it('zooms around a day before our era without moving it', () => {
    const window = { start: fromCivil(-99), end: fromCivil(15) };
    const place = (w: typeof window) => (caesar - w.start) / spanOf(w);
    const near = zoomed(window, 0.1, caesar);
    expect(place(near)).toBeCloseTo(place(window), 9);
    for (const x of [0, 0.3, 0.8, 1])
      expect(place(between(window, near, x))).toBeCloseTo(place(window), 9);
  });

  it('travels between windows of the same length', () => {
    const half = between({ start: 0, end: 10 }, { start: 100, end: 110 }, 0.5);
    expect(half).toEqual({ start: 50, end: 60 });
  });
});

describe('steps of the zoom', () => {
  it('leads from an evening to all of history and back', () => {
    let span: number | null = SHORTEST;
    const out: number[] = [];
    while (span !== null) {
      span = nextSpan(span, 'out');
      if (span !== null) out.push(span);
    }
    expect(out).toHaveLength(16);
    span = spanOf(extent);
    const back: number[] = [];
    while (span > SHORTEST) {
      span = nextSpan(span, 'in') ?? SHORTEST;
      back.push(span);
    }
    expect(back.slice(0, -1)).toEqual(out.reverse());
  });

  it('skips a step that nobody would notice', () => {
    expect(nextSpan(365.2425 * 9.5, 'out')).toBeCloseTo(365.2425 * 30);
    expect(nextSpan(365.2425 * 10.5, 'in')).toBeCloseTo(365.2425 * 3);
  });
});
