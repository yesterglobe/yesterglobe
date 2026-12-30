import { fromCivil, parseDate } from '@atlas/chronology';
import type { RecordSummary } from '@atlas/format';
import { describe, expect, it } from 'vitest';
import { format, type Local, parseMoment, short, ticks, toIso, when, years } from './time.ts';

const iso = (text: string) => {
  const found = parseMoment(text);
  return found && `${toIso(found.t)} ${found.resolution}`;
};

describe('typed dates', () => {
  it.each([
    ['1648', '1648-01-01 year'],
    ['44 v. Chr.', '-0043-01-01 year'],
    ['44 BC', '-0043-01-01 year'],
    ['3.9.1939', '1939-09-03 day'],
    ['1939-09-03', '1939-09-03 day'],
    ['September 1939', '1939-09-01 month'],
    ['3. Sept. 1939', '1939-09-03 day'],
    ['14 October 1066', '1066-10-14 day'],
    ['15. März 44 v. Chr.', '-0043-03-15 day'],
    ['15 March 44\u00a0BCE', '-0043-03-15 day'],
    ['März 44 v. Chr.', '-0043-03-01 month'],
    ['14 n. Chr.', '0014-01-01 year'],
    ['-43', '-0043-01-01 year'],
    ['29.2.1500', '1500-02-29 day'],
  ])('%s', (text, expected) => expect(iso(text)).toBe(expected));

  it.each(['', 'Napoleon', '0', '0 v. Chr.', '32.1.1900', '1.13.1900', '30.2.1939', '10.10.1582'])(
    'rejects "%s"',
    (text) => expect(parseMoment(text)).toBeNull(),
  );
});

describe('scale', () => {
  it.each([
    ['all of history', fromCivil(-3399), fromCivil(2026)],
    ['a century', fromCivil(1900), fromCivil(2000)],
    ['a month', fromCivil(1939, 9), fromCivil(1939, 10)],
    ['a few days', fromCivil(1939, 9, 1), fromCivil(1939, 9, 4)],
    ['a month before our era', fromCivil(-217, 6), fromCivil(-217, 7)],
  ])('labels %s without crowding', (_, start, end) => {
    const labels = ticks(start, end, 1200, 90, 'en').filter((t) => t.label);
    expect(labels.length).toBeGreaterThan(1);
    const x = labels.map(({ t }) => ((t - start) / (end - start)) * 1200);
    const gaps = x.slice(1).map((v, i) => v - (x[i] ?? 0));
    expect(Math.min(...gaps)).toBeGreaterThan(60);
  });
});

describe('the scale of an evening', () => {
  const start = parseDate('1989-11-09T18:00+01:00').earliest;
  const labels = (hours: number, width: number) =>
    ticks(start, start + hours / 24, width, 96, 'de').map(({ label }) => label);

  it('shows full hours in Central European Time, and the date at midnight', () => {
    expect(labels(8, 1000)).toEqual([
      '18:00',
      '19:00',
      '20:00',
      '21:00',
      '22:00',
      '23:00',
      '10. Nov.',
      '01:00',
      '02:00',
    ]);
  });

  it('shows parts of an hour where there is room, and fewer hours on a phone', () => {
    expect(labels(1, 600)).toEqual(['18:00', '18:10', '18:20', '18:30', '18:40', '18:50', '19:00']);
    expect(labels(8, 340)).toEqual(['18:00', '21:00', '10. Nov.']);
  });

  it('shows the clock of a ship to those who are on board', () => {
    const night = parseDate('1912-04-14T22:55-02:58').earliest;
    const ship = (zone?: Local) =>
      ticks(night, night + 2.1 / 24, 520, 96, 'de', zone).map(({ label }) => label);
    expect(ship({ minutes: -178 })).toEqual(['23:00', '23:30', '15. Apr.', '00:30', '01:00']);
    expect(ship()).not.toContain('23:00');
    expect(format(night + 45 / 1440, 'minute', 'de', { minutes: -178 })).toContain('23:40');
  });

  it('shows the calendar of a place to those who are close to it', () => {
    const night = parseDate('1666-09-02T01:00Z', 'julian').earliest;
    const london = { minutes: 0, days: -10 };
    expect(format(night, 'minute', 'de', london)).toBe('2. September 1666, 01:00');
    expect(format(night, 'day', 'en', london)).toBe('2 September 1666');
    expect(short(night, 'day', 'de', london)).toBe('2. Sep. 1666');
    expect(format(night, 'day', 'en')).toBe('12 September 1666');
    const days = ticks(night - 1, night + 4, 1200, 96, 'de', london);
    const [first] = days;
    expect(days.map(({ label }) => label)).toContain('4. Sep.');
    expect(first?.t).toBeGreaterThanOrEqual(night - 1);
  });

  it('goes back to days as soon as there are enough of them', () => {
    expect(ticks(start, start + 10, 1000, 96, 'de').some(({ label }) => label.includes(':'))).toBe(
      false,
    );
  });
});

it('writes a moment into a link and reads it again', () => {
  const t = parseDate('1989-11-09T23:30+01:00').earliest;
  expect(toIso(t, true)).toBe('1989-11-09T22:30Z');
  expect(parseDate(toIso(t, true)).earliest).toBeCloseTo(t, 6);
});

describe('dates of records', () => {
  it('never claims more than is known', () => {
    const { earliest, precision } = parseDate('0722');
    const summary = { start: earliest, precision } as RecordSummary;
    expect(when(summary, 'day', 'en')).toBe('722');
  });
});

describe('the period of a story', () => {
  it('counts years before our era backwards', () => {
    const [start, end] = [parseDate('-0752').earliest, parseDate('0476').latest];
    expect(years({ start, end }, 'de')).toBe('753\u00a0v. Chr. – 476');
    expect(years({ start, end }, 'en')).toBe('753\u00a0BCE – 476');
  });

  it('names one year or two', () => {
    const start = parseDate('1936-01-20').earliest;
    expect(years({ start, end: parseDate('1939-10-30').latest }, 'de')).toBe('1936–1939');
    expect(years({ start, end: parseDate('1936-12-31').latest }, 'de')).toBe('1936');
  });
});
