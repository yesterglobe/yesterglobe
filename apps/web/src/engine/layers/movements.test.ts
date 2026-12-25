import { parseDate } from '@atlas/chronology';
import { describe, expect, it } from 'vitest';
import { cutAtTheEdge, dayAndPart, paceOf, theShortWay } from './movements.ts';

const way = (...xs: number[]) =>
  theShortWay(xs.map((x, t) => ({ t, m: [x, 0.4] }))).map(({ m }) => Number(m[0].toFixed(3)));

describe('ways across the date line', () => {
  it('count on behind the line instead of turning back', () => {
    expect(way(0.9, 0.97, 0.03, 0.06)).toEqual([0.9, 0.97, 1.03, 1.06]);
    expect(way(0.06, 0.02, 0.98, 0.9)).toEqual([0.06, 0.02, -0.02, -0.1]);
  });

  it('come back from there', () => {
    expect(way(0.97, 0.03, 0.05, 0.98)).toEqual([0.97, 1.03, 1.05, 0.98]);
  });

  it('leave all other ways as they are', () => {
    expect(way(0.2, 0.6, 0.3)).toEqual([0.2, 0.6, 0.3]);
  });

  it('are cut at one edge of the map and go on at the other', () => {
    const [west, east, more] = cutAtTheEdge([0.98, 0.4], [1.02, 0.5]);
    expect(more).toBeUndefined();
    expect(west?.to[0]).toBeCloseTo(1);
    expect(east?.from[0]).toBeCloseTo(0);
    expect(east?.to[0]).toBeCloseTo(0.02);
    expect(west?.to[1]).toBeCloseTo(0.45);
    expect(west?.stop).toBeCloseTo(0.5);
  });

  it('are cut towards the west as well', () => {
    const [east, west] = cutAtTheEdge([0.01, 0.4], [-0.01, 0.4]);
    expect(east?.to[0]).toBeCloseTo(0);
    expect(west?.from[0]).toBeCloseTo(1);
    expect(west?.to[0]).toBeCloseTo(0.99);
  });

  it('stay in one piece everywhere else', () => {
    expect(cutAtTheEdge([1.2, 0.4], [1.3, 0.4])).toHaveLength(1);
  });
});

describe('the trail behind a march', () => {
  it('fades at the same pace for every march of some weeks', () => {
    expect(paceOf([100, 104, 110])).toBe(1);
    expect(paceOf([])).toBe(1);
  });

  it('stays longer when the way took months or years', () => {
    const [months, years] = [paceOf([-174_000, -173_776]), paceOf([-173_600, -172_610])];
    expect(months).toBeGreaterThan(5);
    expect(years).toBeGreaterThan(months);
  });
});

describe('the clock of a march', () => {
  /** Minutes from one moment to the next, the way the graphics card works them out. */
  const minutes = (from: string, to: string) => {
    const [a, b] = [from, to].map((t) => dayAndPart(parseDate(t).earliest).map(Math.fround));
    const [day = 0, part = 0] = a ?? [];
    const [later = 0, rest = 0] = b ?? [];
    return Math.fround(later - day + Math.fround(rest - part)) * 1440;
  };

  it('is exact to the minute, for a flight of a few hours as for a voyage long before', () => {
    expect(minutes('1943-07-28T01:00+02:00', '1943-07-28T01:01+02:00')).toBeCloseTo(1, 1);
    expect(minutes('1943-07-27T23:50+02:00', '1943-07-28T04:00+02:00')).toBeCloseTo(250, 1);
    expect(minutes('-0479-09-27T06:00+00:00', '-0479-09-27T06:07+00:00')).toBeCloseTo(7, 1);
  });
});
