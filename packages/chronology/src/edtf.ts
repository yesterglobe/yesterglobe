import {
  type CivilDateTime,
  daysInMonth,
  fromCivil,
  fromGregorian,
  fromJulian,
  type Instant,
} from './instant.ts';

/**
 * Dates in the atlas are written in a subset of EDTF (ISO 8601-2):
 *
 *   1939                      year
 *   1939-09                   month
 *   1939-09-01                day
 *   1939-09-01T04:47+01:00    minute, with the offset in force at that place
 *   -0043-03-15               15 March 44 BCE (astronomical years)
 *   193X, 19XX                decade, century
 *   0632~                     approximate; `?` uncertain; `%` both
 *
 * One deviation from EDTF: dates before the Gregorian reform are Julian unless the
 * record says otherwise, because that is how every source states them.
 *
 * A date is never a point. It is the interval of instants the text allows, so
 * "1939" and "1939-09-01" can be compared without inventing precision.
 */
export type Precision = 'century' | 'decade' | 'year' | 'month' | 'day' | 'minute';
export type Qualifier = 'exact' | 'approximate' | 'uncertain' | 'approximate-uncertain';
export type Calendar = 'gregorian' | 'julian';

export interface HistoricalDate {
  text: string;
  earliest: Instant;
  /** Exclusive upper bound. */
  latest: Instant;
  precision: Precision;
  qualifier: Qualifier;
  /** The date as written, in its own calendar and at its own local time. */
  civil: CivilDateTime;
}

const PATTERN =
  /^(-?\d{4,6}|-?\d{2,3}X|-?\d{2}XX)(?:-(\d{2})(?:-(\d{2})(?:T(\d{2}):(\d{2})(Z|[+-]\d{2}:\d{2}))?)?)?([~?%])?$/;

const QUALIFIERS: Record<string, Qualifier> = {
  '~': 'approximate',
  '?': 'uncertain',
  '%': 'approximate-uncertain',
};

export class DateFormatError extends Error {
  constructor(text: string, reason: string) {
    super(`"${text}" is not a valid date: ${reason}`);
    this.name = 'DateFormatError';
  }
}

/** Without a calendar, dates before 15 October 1582 are Julian, as in all historical writing. */
export function parseDate(text: string, calendar?: Calendar): HistoricalDate {
  const match = PATTERN.exec(text);
  if (!match) throw new DateFormatError(text, 'expected EDTF, e.g. 1939-09-01 or -0043-03-15');
  const [, yearText = '', monthText, dayText, hourText, minuteText, offsetText, mark] = match;
  const qualifier = mark ? (QUALIFIERS[mark] ?? 'exact') : 'exact';
  const toInstant =
    calendar === 'julian' ? fromJulian : calendar === 'gregorian' ? fromGregorian : fromCivil;
  const make = (earliest: Instant, latest: Instant, precision: Precision): HistoricalDate => ({
    text,
    earliest,
    latest,
    precision,
    qualifier,
    civil: {
      year: Number(yearText.replaceAll('X', '0')),
      month: Number(monthText ?? 1),
      day: Number(dayText ?? 1),
      hour: Number(hourText ?? 0),
      minute: Number(minuteText ?? 0),
    },
  });

  if (yearText.includes('X')) {
    if (monthText) throw new DateFormatError(text, 'a decade or century cannot have a month');
    const width = yearText.endsWith('XX') ? 100 : 10;
    const first = Number(yearText.replaceAll('X', '0'));
    return make(toInstant(first), toInstant(first + width), width === 100 ? 'century' : 'decade');
  }

  const year = Number(yearText);
  if (!monthText) return make(toInstant(year), toInstant(year + 1), 'year');

  const month = Number(monthText);
  if (month < 1 || month > 12) throw new DateFormatError(text, `month ${monthText} does not exist`);
  if (!dayText) {
    const next = month === 12 ? toInstant(year + 1, 1) : toInstant(year, month + 1);
    return make(toInstant(year, month), next, 'month');
  }

  const day = Number(dayText);
  const julian = calendar === 'julian' || (calendar === undefined && year < 1582);
  const longest = julian && month === 2 && year % 4 === 0 ? 29 : daysInMonth(year, month);
  if (day < 1 || day > longest) throw new DateFormatError(text, `day ${dayText} does not exist`);
  const start = toInstant(year, month, day);
  if (!hourText) return make(start, start + 1, 'day');

  const hour = Number(hourText);
  const minute = Number(minuteText);
  if (hour > 23 || minute > 59) throw new DateFormatError(text, 'time of day is out of range');
  const instant = start + (hour * 60 + minute - parseOffset(offsetText)) / 1440;
  return make(instant, instant + 1 / 1440, 'minute');
}

function parseOffset(offset: string | undefined): number {
  if (!offset || offset === 'Z') return 0;
  const sign = offset.startsWith('-') ? -1 : 1;
  return sign * (Number(offset.slice(1, 3)) * 60 + Number(offset.slice(4, 6)));
}

/** How a span of time is written in a record: one date, or a start and an optional end. */
export type SpanInput =
  string | { start: string; end?: string | null | undefined; calendar?: Calendar | undefined };

export interface TimeSpan {
  start: HistoricalDate;
  /** `null` means still ongoing. */
  end: HistoricalDate | null;
}

export function parseSpan(input: SpanInput): TimeSpan {
  if (typeof input === 'string') {
    const date = parseDate(input);
    return { start: date, end: date };
  }
  const start = parseDate(input.start, input.calendar);
  if (input.end === null) return { start, end: null };
  const end = input.end === undefined ? start : parseDate(input.end, input.calendar);
  if (end.latest <= start.earliest) {
    throw new DateFormatError(`${input.start} … ${end.text}`, 'the end is before the start');
  }
  return { start, end };
}
