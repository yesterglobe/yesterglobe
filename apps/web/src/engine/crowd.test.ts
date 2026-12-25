import { parseDate } from '@atlas/chronology';
import { Scene } from '@atlas/format';
import { describe, expect, it } from 'vitest';
import { crowdOf, lightsAt, momentOf, PEOPLE_PER_LIGHT, waitingAt } from './crowd.ts';

const at = (text: string) => parseDate(text).earliest;
const MINUTE = 1 / 1440;

/** One street from east to west, a bit more than two kilometres long. */
const scene = Scene.parse({
  time: '1989',
  ground: 'ground.geojson',
  crowds: [
    {
      at: [13.41, 52.5],
      along: [13.42, 52.5],
      counts: [
        { t: '1989-11-09T20:00+01:00', people: 100 },
        { t: '1989-11-09T22:00+01:00', people: 500 },
      ],
      until: '1989-11-09T23:30+01:00',
    },
  ],
  gates: [
    {
      name: { de: 'Tor', en: 'Gate' },
      at: [13.4, 52.5],
      way: [
        [13.41, 52.5],
        [13.4, 52.5],
        [13.38, 52.5],
      ],
      checked: { t: '1989-11-09T21:00+01:00' },
      opened: { t: '1989-11-09T23:30+01:00' },
      passed: [
        {
          time: { start: '1989-11-09T23:30+01:00', end: '1989-11-10T00:15+01:00' },
          people: 20000,
        },
      ],
    },
  ],
});
const crowd = crowdOf(scene);
const walking = crowdOf({ ...scene, crowds: [] });
const open = at('1989-11-09T23:30+01:00');

describe('people who wait', () => {
  const { counts, until } = crowd.waiting[0] ?? { counts: [], until: 0 };
  const people = (t: number) => waitingAt({ counts, until }, t);

  it('are as many as somebody counted, and in between a number in between', () => {
    expect(people(at('1989-11-09T20:00+01:00'))).toBeCloseTo(100);
    expect(people(at('1989-11-09T21:00+01:00'))).toBeCloseTo(300);
    expect(people(at('1989-11-09T22:30+01:00'))).toBeCloseTo(500);
  });

  it('gather slowly and are gone after the gate has opened', () => {
    expect(people(at('1989-11-09T19:00+01:00'))).toBe(0);
    expect(people(at('1989-11-09T19:45+01:00'))).toBeCloseTo(50);
    expect(people(open + 30 * MINUTE)).toBe(0);
  });

  it('are drawn as one light for ten', () => {
    const lights = lightsAt(crowd, at('1989-11-09T20:30+01:00'), 0);
    expect(lights).toHaveLength(200 / PEOPLE_PER_LIGHT);
  });
});

describe('people who walk through a gate', () => {
  it('are nowhere before anybody is let through', () => {
    expect(lightsAt(walking, at('1989-11-09T20:59+01:00'), 0)).toHaveLength(0);
  });

  it('come one by one while papers are checked, and then all at once', () => {
    const before = lightsAt(walking, open - 5 * MINUTE, 0).length;
    const after = lightsAt(walking, open + 30 * MINUTE, 0).length;
    expect(before).toBeGreaterThan(0);
    expect(after).toBeGreaterThan(before * 10);
  });

  it('are as many as somebody counted', () => {
    // So soon after the opening nobody has reached the end of the street.
    const lights = lightsAt(walking, open + 15 * MINUTE, 0).length;
    const early = lightsAt(walking, open - MINUTE, 0).length;
    const counted = (20000 / PEOPLE_PER_LIGHT) * (15 / 45);
    expect(lights - early).toBeGreaterThan(counted * 0.9);
    expect(lights - early).toBeLessThan(counted * 1.1);
  });

  it('move on at the pace of a walk', () => {
    const farthest = (t: number) => Math.min(...lightsAt(walking, t, 0).map(({ x }) => x));
    const start = farthest(at('1989-11-09T21:05+01:00'));
    const later = farthest(at('1989-11-09T21:15+01:00'));
    const metres = (start - later) / crowd.metre;
    expect(metres).toBeGreaterThan(500);
    expect(metres).toBeLessThan(1100);
  });

  it('follow from the time alone, so that everybody sees the same', () => {
    const t = open + 10 * MINUTE;
    lightsAt(walking, t + 1, 5);
    expect(lightsAt(walking, t, 0)).toEqual(lightsAt(crowdOf({ ...scene, crowds: [] }), t, 0));
  });

  it('are no longer news after a week', () => {
    expect(lightsAt(walking, open + 9, 0)).toHaveLength(0);
  });
});

it('takes the middle of a day if no clock is known', () => {
  expect(momentOf('1989-12-22')).toBe(at('1989-12-22') + 0.5);
  expect(momentOf('1989-11-09T23:30+01:00')).toBe(open);
});
