import type { Instant } from '@atlas/chronology';

/** The stretch of time that the timeline shows. */
export interface TimeWindow {
  start: Instant;
  end: Instant;
}

const YEAR = 365.2425;
/** Days. Six hours: the length of an evening that changes everything. */
export const SHORTEST = 0.25;
/** The same on board of a voyage, where the last minutes of a landing count. */
export const ABOARD = 6 / 1440;
/** Air on both sides of the window, so that the first and the last day do not stick to the edge. */
const MARGIN = 0.02;
/** Spans that one step of the zoom leads to: round numbers, each two to four times the last. */
const STOPS = [
  15 / 1440,
  1 / 24,
  0.125,
  0.5,
  1,
  2,
  5,
  14,
  YEAR / 12,
  YEAR / 4,
  YEAR / 2,
  YEAR,
].concat([3, 10, 30, 100, 300, 1000, 3000].map((years) => years * YEAR));

export const spanOf = ({ start, end }: TimeWindow): number => end - start;

export const around = (center: Instant, span: number): TimeWindow => ({
  start: center - span / 2,
  end: center + span / 2,
});

/** The nearest window that is neither too short nor outside of history. */
export function fit(
  { start, end }: TimeWindow,
  extent: TimeWindow,
  shortest = SHORTEST,
): TimeWindow {
  const whole = spanOf(extent);
  const span = Math.max(shortest, Math.min(whole * (1 + 2 * MARGIN), end - start));
  // All of history sits in the middle.
  const margin = span < whole ? Math.min(span * MARGIN, whole - span) : (span - whole) / 2;
  const low = extent.start - margin;
  const high = extent.end + margin - span;
  const from = Math.max(low, Math.min(high, (start + end - span) / 2));
  return { start: from, end: from + span };
}

/** A longer or shorter window in which `center` keeps its place on the screen. */
export function zoomed({ start, end }: TimeWindow, factor: number, center: Instant): TimeWindow {
  return { start: center - (center - start) * factor, end: center + (end - center) * factor };
}

/** The next round span, or null for all of history. */
export function nextSpan(
  span: number,
  direction: 'in' | 'out',
  shortest = SHORTEST,
): number | null {
  if (direction === 'in')
    return Math.max(shortest, STOPS.findLast((stop) => stop < span / 1.2) ?? shortest);
  return STOPS.find((stop) => stop > span * 1.2) ?? null;
}

/**
 * The window on its way from one to another, `x` from 0 to 1. The span grows by the same factor in
 * every moment, and what both windows show at the same place does not move at all.
 */
export function between(from: TimeWindow, to: TimeWindow, x: number): TimeWindow {
  const [a, b] = [spanOf(from), spanOf(to)];
  const span = a * (b / a) ** x;
  const share = Math.abs(b / a - 1) < 1e-6 ? x : (span - a) / (b - a);
  const start = from.start + (to.start - from.start) * share;
  return { start, end: start + span };
}
