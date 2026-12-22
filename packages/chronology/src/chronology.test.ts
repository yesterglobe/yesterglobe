import { describe, expect, it } from 'vitest';
import {
  formatDate,
  fromCivil,
  fromGregorian,
  fromJulian,
  parseDate,
  parseSpan,
  toCivil,
  toGregorian,
} from './index.ts';

describe('instants', () => {
  it('agrees with the platform calendar', () => {
    for (const iso of ['1600-02-29', '1939-09-01', '1970-01-01', '2024-12-31']) {
      const [y = 0, m, d] = iso.split('-').map(Number);
      expect(fromGregorian(y, m, d)).toBe(Date.parse(`${iso}T00:00Z`) / 86400000);
    }
  });

  it('round-trips every month boundary from 4000 BCE to 2100', () => {
    for (let year = -3999; year <= 2100; year += 7) {
      for (let month = 1; month <= 12; month++) {
        const { year: y, month: m, day } = toGregorian(fromGregorian(year, month, 1));
        expect([y, m, day]).toEqual([year, month, 1]);
      }
    }
  });

  it('converts Julian dates', () => {
    // The October Revolution, and the last Julian day before the Gregorian reform.
    expect(fromJulian(1917, 10, 25)).toBe(fromGregorian(1917, 11, 7));
    expect(fromJulian(1582, 10, 5)).toBe(fromGregorian(1582, 10, 15));
    expect(fromJulian(-43, 3, 15)).toBe(fromGregorian(-43, 3, 13));
  });

  it('uses the calendar that was in force', () => {
    expect(toCivil(fromJulian(1066, 10, 14))).toMatchObject({ year: 1066, month: 10, day: 14 });
    // Thursday 4 October 1582 was followed by Friday 15 October 1582.
    expect(fromCivil(1582, 10, 15) - fromCivil(1582, 10, 4)).toBe(1);
    for (let year = -3399; year <= 2100; year += 11) {
      for (const [month, day] of [
        [1, 1],
        [2, 28],
        [3, 1],
        [12, 31],
      ] as const) {
        expect(toCivil(fromCivil(year, month, day))).toMatchObject({ year, month, day });
      }
    }
    expect(toCivil(fromCivil(1500, 2, 29))).toMatchObject({ year: 1500, month: 2, day: 29 });
  });
});

describe('historical dates', () => {
  it('keeps the uncertainty of coarse dates as an interval', () => {
    const year = parseDate('1939');
    expect(year.latest - year.earliest).toBe(365);
    expect(parseDate('19XX').precision).toBe('century');
    expect(parseDate('0632~').qualifier).toBe('approximate');
  });

  it('honours the local offset', () => {
    const local = parseDate('1939-09-01T04:47+01:00');
    expect(local.earliest).toBeCloseTo(fromGregorian(1939, 9, 1) + (3 * 60 + 47) / 1440, 9);
    expect(formatDate(local, 'de')).toBe('1. September 1939, 04:47');
  });

  it('reads dates before the reform as Julian unless told otherwise', () => {
    expect(parseDate('1066-10-14').earliest).toBe(fromJulian(1066, 10, 14));
    expect(parseDate('1066-10-20', 'gregorian').earliest).toBe(fromJulian(1066, 10, 14));
    expect(parseDate('1500-02-29').precision).toBe('day');
  });

  it('writes years before the common era the way people do', () => {
    expect(formatDate(parseDate('-0043-03-15'), 'de')).toBe('15. März 44\u00a0v. Chr.');
    expect(formatDate(parseDate('-0043~'), 'en')).toBe('c. 44\u00a0BCE');
  });

  it.each(['1939-13', '1939-02-30', '01.09.1939', '1939-9-1', '1939-09-01T04:47'])(
    'rejects %s',
    (text) => {
      expect(() => parseDate(text)).toThrow();
    },
  );

  it('rejects spans that end before they start', () => {
    expect(() => parseSpan({ start: '1939-09-28', end: '1939-09-08' })).toThrow(/before the start/);
    expect(parseSpan({ start: '1949-05-23', end: null }).end).toBeNull();
  });
});
