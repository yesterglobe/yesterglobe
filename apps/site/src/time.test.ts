import { fromCivil, ONGOING, parseSpan } from '@atlas/chronology';
import { describe, expect, it } from 'vitest';
import {
  formatSpan,
  formatYears,
  isoSpan,
  readYear,
  slugToYear,
  toIso,
  withoutClock,
  yearsOf,
  yearToSlug,
} from './time.ts';

const span = (start: string, end?: string | null) =>
  parseSpan(end === undefined ? start : { start, end });

describe('time on pages', () => {
  it('says month and year only once', () => {
    expect(formatSpan(span('1939-09-07', '1939-09-10'), 'de')).toBe('7. bis 10. September 1939');
    expect(formatSpan(span('1939-09-07', '1939-09-10'), 'en')).toBe('7 to 10 September 1939');
    expect(formatSpan(span('1939-08-30', '1939-09-10'), 'de')).toBe(
      '30. August bis 10. September 1939',
    );
    expect(formatSpan(span('1939-12-30', '1940-01-02'), 'en')).toBe(
      '30 December 1939 to 2 January 1940',
    );
  });

  it('names the day only once if hours are known', () => {
    const hours = span('1939-09-03T11:00+01:00', '1939-09-03T17:00+01:00');
    expect(formatSpan(hours, 'de')).toBe('3. September 1939, 11:00 bis 17:00');
    expect(formatSpan(withoutClock(hours), 'en')).toBe('3 September 1939');
  });

  it('keeps what is uncertain, and what goes on', () => {
    expect(formatSpan(span('-0752~'), 'de')).toBe('um 753\u00a0v. Chr.');
    expect(formatSpan(span('1998-11-20', null), 'en')).toBe('since 20 November 1998');
  });

  it('writes spans of years across the turn of the era', () => {
    const { start, end } = span('-0752', '0476');
    expect(formatYears(start.earliest, end?.latest ?? 0, 'de')).toBe('753\u00a0v. Chr. bis 476');
  });

  it('names no last year for what goes on', () => {
    expect(formatYears(fromCivil(2012), ONGOING, 'de')).toBe('seit 2012');
    expect(formatYears(fromCivil(2012), ONGOING, 'en')).toBe('since 2012');
  });

  it('has an address for every year and finds the way back', () => {
    for (const year of [-3399, -43, 0, 1, 117, 1939])
      expect(slugToYear(yearToSlug(year))).toBe(year);
    expect(yearToSlug(-43)).toBe('44-bce');
    expect(yearToSlug(0)).toBe('1-bce');
    for (const wrong of ['0', '044', '1939-bc', '20000', 'x']) expect(slugToYear(wrong)).toBeNull();
  });

  it('understands years as people type them', () => {
    expect(readYear('1648')).toBe(1648);
    expect(readYear(' 44 v. Chr. ')).toBe(-43);
    expect(readYear('44 v.Chr.')).toBe(-43);
    expect(readYear('44\u00a0v.  Chr')).toBe(-43);
    expect(readYear(`1${' '.repeat(100_000)}x`)).toBeNull();
    expect(readYear('44 BC')).toBe(-43);
    expect(readYear('-44')).toBe(-43);
    expect(readYear('800 n. Chr.')).toBe(800);
    expect(readYear('0')).toBeNull();
    expect(readYear('Rom')).toBeNull();
  });

  it('writes dates for machines, also before our era', () => {
    expect(toIso(span('-0043-03-15').start.earliest)).toBe('-0043-03-15');
  });

  it('names the year that people wrote, not the one of our calendar', () => {
    const years = (time: { start: string; end?: string; calendar?: 'julian' }) => {
      const span = parseSpan(time);
      const end = span.end?.latest ?? span.start.latest;
      return yearsOf(span, { start: span.start.earliest, end }, 'en');
    };
    expect(years({ start: '1711-12-25', calendar: 'julian' })).toBe('1711');
    expect(years({ start: '1666-09-01', end: '1711-12-25', calendar: 'julian' })).toBe('1666–1711');
    expect(years({ start: '1939', end: '1945' })).toBe('1939–1945');
    expect(years({ start: '-0043-03-15' })).toMatch(/^44\sBCE$/);
  });
  it('counts a night at sea to the days on board, not to those in Greenwich', () => {
    expect(isoSpan(span('1912-04-14T23:40-02:58', '1912-04-15T02:20-02:58'))).toBe(
      '1912-04-14/1912-04-15',
    );
    expect(isoSpan(span('1989-11-09T19:00+01:00', '1989-11-09T23:30+01:00'))).toBe('1989-11-09');
    expect(isoSpan(span('1939-09-01', '1939-09'))).toBe('1939-09-01/1939-09-30');
    expect(isoSpan(span('1998-11-20', null))).toBe('1998-11-20/..');
  });
});
