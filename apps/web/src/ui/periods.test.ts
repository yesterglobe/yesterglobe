import { fromCivil } from '@atlas/chronology';
import { describe, expect, it } from 'vitest';
import { spanOf, type TimeWindow } from '../engine/window.ts';
import { paged, parsePeriod, periodOf, spanFor, spanLabel, stepped, unitOf } from './periods.ts';
import { toIso } from './time.ts';

/** First and last day, both inclusive. */
const days = (window: TimeWindow | null) =>
  window && `${toIso(window.start)} ${toIso(window.end - 1)}`;
const invasion = fromCivil(1939, 9, 1);
const caesar = fromCivil(-43, 3, 15);

describe('periods of the calendar', () => {
  it.each([
    ['week', invasion, '1939-08-28 1939-09-03'],
    ['month', invasion, '1939-09-01 1939-09-30'],
    ['month', fromCivil(1944, 12, 16), '1944-12-01 1944-12-31'],
    ['year', invasion, '1939-01-01 1939-12-31'],
    ['decade', invasion, '1930-01-01 1939-12-31'],
    ['century', invasion, '1901-01-01 2000-12-31'],
    ['century', fromCivil(1900, 6), '1801-01-01 1900-12-31'],
    ['millennium', invasion, '1001-01-01 2000-12-31'],
    ['month', caesar, '-0043-03-01 -0043-03-31'],
    ['decade', caesar, '-0048-01-01 -0039-12-31'],
    ['century', caesar, '-0099-01-01 0000-12-31'],
    ['century', fromCivil(-99), '-0099-01-01 0000-12-31'],
    ['century', fromCivil(-100), '-0199-01-01 -0100-12-31'],
    ['decade', fromCivil(0), '-0008-01-01 0000-12-31'],
    ['decade', fromCivil(1), '0001-01-01 0009-12-31'],
    ['century', fromCivil(1), '0001-01-01 0100-12-31'],
  ] as const)('%s around %s', (unit, t, expected) =>
    expect(days(periodOf(unit, t))).toBe(expected),
  );

  it('are recognised, and turned like pages', () => {
    const month = periodOf('month', invasion);
    expect(unitOf(month)).toBe('month');
    expect(days(paged(month, 1))).toBe('1939-10-01 1939-10-31');
    expect(days(paged(month, -1))).toBe('1939-08-01 1939-08-31');
    expect(days(paged(periodOf('century', caesar), 1))).toBe('0001-01-01 0100-12-31');
  });

  it('are not needed to turn a page', () => {
    const window = { start: invasion, end: invasion + 12 };
    expect(unitOf(window)).toBeNull();
    expect(paged(window, -1)).toEqual({ start: invasion - 12, end: invasion });
  });
});

describe('steps with the arrow keys', () => {
  const year = 365.25;
  it.each([
    [60, 1, false, '1939-09-02'],
    [60, 1, true, '1939-10-01'],
    [year * 10, -1, false, '1939-08-01'],
    [year * 10, 1, true, '1940-01-01'],
    [year * 100, 1, false, '1940-01-01'],
    [year * 1000, 1, false, '1940-01-01'],
    [year * 5400, 1, false, '2001-01-01'],
    [year * 5400, -1, true, '1001-01-01'],
  ] as const)('over %d days', (span, direction, large, expected) =>
    expect(toIso(stepped(invasion, span, direction, large))).toBe(expected),
  );

  it('are hours or minutes in the shortest windows', () => {
    expect(stepped(invasion, 5, 1)).toBeCloseTo(invasion + 1 / 24, 9);
    expect(stepped(invasion, 0.25, 1)).toBeCloseTo(invasion + 5 / 1440, 9);
    expect(stepped(invasion, 0.25, -1, true)).toBeCloseTo(invasion - 1 / 24, 9);
  });

  it('do not get stuck at the beginning of a year', () => {
    expect(toIso(stepped(fromCivil(-43), year * 100, -1))).toBe('-0044-01-01');
    expect(toIso(stepped(fromCivil(1) + 0.5, year * 100, -1))).toBe('0000-01-01');
  });
});

describe('length of a window', () => {
  it.each([
    [6 / 1440, '6 Minuten', '6 minutes'],
    [0.25, '6 Stunden', '6 hours'],
    [1, '1 Tag', '1 day'],
    [1.5, '2 Tage', '2 days'],
    [30, '1 Monat', '1 month'],
    [45, '45 Tage', '45 days'],
    [91, '3 Monate', '3 months'],
    [365, '1 Jahr', '1 year'],
    [365.25 * 2.5, '2,5 Jahre', '2.5 years'],
    [365.25 * 5426, '5.426 Jahre', '5,426 years'],
  ])('of %d days', (span, de, en) =>
    expect([spanLabel(span, 'de'), spanLabel(span, 'en')]).toEqual([de, en]),
  );
});

describe('typed periods', () => {
  it.each([
    ['1618–1648', '1618-01-01 1648-12-31'],
    ['1618-1648', '1618-01-01 1648-12-31'],
    ['1939–45', '1939-01-01 1945-12-31'],
    ['1914-18', '1914-01-01 1918-12-31'],
    ['44 bis 30 v. Chr.', '-0043-01-01 -0029-12-31'],
    ['27 v. Chr. – 14', '-0026-01-01 0014-12-31'],
    ['27 BCE to 14 CE', '-0026-01-01 0014-12-31'],
    ['September 1939 – Mai 1945', '1939-09-01 1945-05-31'],
    ['1.9.1939 - 8.5.1945', '1939-09-01 1945-05-08'],
    ['1939-09-01 – 1945-05-08', '1939-09-01 1945-05-08'],
  ])('%s', (text, expected) => expect(days(parsePeriod(text))).toBe(expected));

  it.each(['1939', 'Napoleon', '1648–1618', '30 bis 44 v. Chr.', '1939 –', '15. März 44 v. Chr.'])(
    'does not take "%s" for one',
    (text) => expect(parsePeriod(text)).toBeNull(),
  );
});

describe('the span around a typed date', () => {
  it('stays, unless the date could not be read in it', () => {
    const history = spanOf({ start: fromCivil(-3399), end: fromCivil(2027) });
    expect(spanFor('year', 365 * 30)).toBe(365 * 30);
    expect(spanFor('year', 10)).toBeGreaterThan(365);
    expect(spanFor('day', history)).toBeLessThan(366);
  });
});
