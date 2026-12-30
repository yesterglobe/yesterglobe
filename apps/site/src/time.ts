import {
  formatDate,
  formatYear,
  type HistoricalDate,
  type Instant,
  type Locale,
  monthName,
  ONGOING,
  toCivil,
} from '@atlas/chronology';

/** "7. bis 10. September 1939": says nothing twice, and nothing more precisely than it is known. */
export function formatSpan(
  { start, end }: { start: HistoricalDate; end: HistoricalDate | null },
  locale: Locale,
): string {
  const from = formatDate(start, locale);
  if (!end) return locale === 'de' ? `seit ${from}` : `since ${from}`;
  const to = formatDate(end, locale);
  if (from === to) return from;
  const until = locale === 'de' ? 'bis' : 'to';
  const [a, b] = [start.civil, end.civil];
  const exact = start.qualifier === 'exact' && end.qualifier === 'exact';
  const sameDay = a.year === b.year && a.month === b.month && a.day === b.day;
  if (exact && start.precision === 'minute' && end.precision === 'minute' && sameDay)
    return `${from} ${until} ${to.slice(to.lastIndexOf(' ') + 1)}`;
  if (exact && start.precision === 'day' && end.precision === 'day' && a.year === b.year) {
    if (a.month === b.month) {
      if (a.day === b.day) return from;
      return locale === 'de' ? `${a.day}. ${until} ${to}` : `${a.day} ${until} ${to}`;
    }
    const month = monthName(a.month, locale);
    return locale === 'de'
      ? `${a.day}. ${month} ${until} ${to}`
      : `${a.day} ${month} ${until} ${to}`;
  }
  return `${from} ${until} ${to}`;
}

/** For places where the day is precise enough. */
export function withoutClock({
  start,
  end,
}: {
  start: HistoricalDate;
  end: HistoricalDate | null;
}) {
  const day = (date: HistoricalDate): HistoricalDate =>
    date.precision === 'minute' ? { ...date, precision: 'day' } : date;
  return { start: day(start), end: end && day(end) };
}

/** "1936–1939", "753 v. Chr. bis 476", or a single year. */
export function formatYears(start: Instant, end: Instant, locale: Locale): string {
  // The end is exclusive: what ends with a year must not reach into the next.
  const [first, last] = [toCivil(start).year, toCivil(end - 0.01).year];
  if (end >= ONGOING) return `${locale === 'de' ? 'seit' : 'since'} ${formatYear(first, locale)}`;
  return range(first, last, locale);
}

function range(first: number, last: number, locale: Locale): string {
  const [from, to] = [formatYear(first, locale), formatYear(last, locale)];
  if (first === last) return from;
  return first > 0 ? `${from}–${to}` : `${from} ${locale === 'de' ? 'bis' : 'to'} ${to}`;
}

/** The same for a record. Christmas 1711 in the old calendar is not yet 1712, as it is in ours. */
export function yearsOf(
  time: { start: HistoricalDate; end: HistoricalDate | null },
  { start, end }: { start: Instant; end: Instant },
  locale: Locale,
): string {
  const exact = (date: HistoricalDate) => date.precision === 'day' || date.precision === 'minute';
  if (!time.end || !exact(time.end) || end >= ONGOING) return formatYears(start, end, locale);
  return range(time.start.civil.year, time.end.civil.year, locale);
}

/** The first day in the form that machines expect. Schema.org counts years like we do. */
export const toIso = (t: Instant): string => isoDay(toCivil(t));

function isoDay({ year, month, day }: { year: number; month: number; day: number }): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${isoYear(year)}-${two(month)}-${two(day)}`;
}

/** The same for a stretch of time. A moment counts to the day on which it was where it happened. */
export function isoSpan({
  start,
  end,
}: {
  start: HistoricalDate;
  end: HistoricalDate | null;
}): string {
  const day = (date: HistoricalDate, t: Instant) =>
    date.precision === 'minute' ? isoDay(date.civil) : toIso(t);
  const first = day(start, start.earliest);
  const last = end ? day(end, end.latest - 1) : '..';
  return first === last ? first : `${first}/${last}`;
}

export function isoYear(year: number): string {
  return `${year < 0 ? '-' : ''}${String(Math.abs(year)).padStart(4, '0')}`;
}

/** Years in addresses are written as people say them: `/years/44-bce`, `/years/1648`. */
export function yearToSlug(year: number): string {
  return year > 0 ? String(year) : `${1 - year}-bce`;
}
export function slugToYear(slug: string): number | null {
  const match = /^([1-9]\d{0,3})(-bce)?$/.exec(slug);
  if (!match) return null;
  const year = Number(match[1]);
  return match[2] ? 1 - year : year;
}

/** What someone typed into the field for a year: "1648", "44 v. Chr.", "-43", "500 BC". */
export function readYear(text: string): number | null {
  // Nobody needs more room for a year, and a pattern should not have to search through a book.
  if (text.length > 40) return null;
  const match =
    /^(-?\d{1,4}) ?(v\. ?(?:chr|u)\b.*|v (?:chr|u)\b.*|bce?|b\.c\..*)?(n\.? ?chr\.?|ce|ad)?$/i.exec(
      text.trim().replace(/\s+/g, ' '),
    );
  if (!match) return null;
  const year = Number(match[1]);
  if (match[2]) return year > 0 ? 1 - year : null;
  // Nobody means the year 0 of the astronomers. A minus says "before our era".
  if (year === 0) return null;
  return year < 0 ? 1 + year : year;
}
