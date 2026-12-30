import { fromCivil, type Instant, type Locale, type Resolution, toCivil } from '@atlas/chronology';
import type { Atlas } from '../engine/atlas.ts';
import { around, spanOf, type TimeWindow } from '../engine/window.ts';
import { BEFORE, type Local, parseMoment, resolutionFor, short } from './time.ts';

const YEAR = 365.2425;
const MONTH = YEAR / 12;

/** Periods as a calendar knows them, from short to long. */
export const UNITS = ['week', 'month', 'year', 'decade', 'century', 'millennium'] as const;
export type Unit = (typeof UNITS)[number];

/** The calendar period around a moment. */
export function periodOf(unit: Unit, t: Instant): TimeWindow {
  if (unit === 'week') {
    const day = Math.floor(t);
    // Day 0 was a Thursday, and a week begins on Monday.
    const monday = day - ((((day + 3) % 7) + 7) % 7);
    return { start: monday, end: monday + 7 };
  }
  const { year, month } = toCivil(t);
  if (unit === 'month')
    return {
      start: fromCivil(year, month),
      end: month === 12 ? fromCivil(year + 1) : fromCivil(year, month + 1),
    };
  const [first, next] = unit === 'year' ? [year, year + 1] : yearsAround(year, unit);
  return { start: fromCivil(first), end: fromCivil(next) };
}

/**
 * First year of a period, and the first after it. The 20th century is 1901 to 2000, but the thirties
 * are 1930 to 1939. Before our era the same is counted backwards, without a year between 1 BCE and 1.
 */
function yearsAround(
  year: number,
  unit: Exclude<Unit, 'week' | 'month' | 'year'>,
): [first: number, next: number] {
  const n = year > 0 ? year : 1 - year;
  const size = unit === 'century' ? 100 : 1000;
  const [low, high] =
    unit === 'decade'
      ? [Math.max(1, n - (n % 10)), n - (n % 10) + 9]
      : [(Math.ceil(n / size) - 1) * size + 1, Math.ceil(n / size) * size];
  return year > 0 ? [low, high + 1] : [1 - high, 2 - low];
}

/** The unit that a window shows exactly, if there is one. */
export function unitOf(window: TimeWindow): Unit | null {
  const near = spanOf(window) * 0.01;
  const middle = (window.start + window.end) / 2;
  const fits = (unit: Unit) => {
    const { start, end } = periodOf(unit, middle);
    return Math.abs(start - window.start) < near && Math.abs(end - window.end) < near;
  };
  return UNITS.find(fits) ?? null;
}

/** The window before or after this one: the next month after a month, or else as many days. */
export function paged(window: TimeWindow, direction: 1 | -1): TimeWindow {
  const shift = spanOf(window) * direction;
  const unit = unitOf(window);
  if (unit) return periodOf(unit, (window.start + window.end) / 2 + shift);
  return { start: window.start + shift, end: window.end + shift };
}

/** Where one step with an arrow key leads: the next day, month, year … that can be seen. */
export function stepped(t: Instant, span: number, direction: 1 | -1, large = false): Instant {
  const steps = [1 / 288, 1 / 24, 1, 'month', 'year', 'decade', 'century', 'millennium'] as const;
  const fine = [0.6, 9, 400, MONTH * 400, YEAR * 400, YEAR * 4000].findIndex(
    (most) => span <= most,
  );
  const step = steps[(fine < 0 ? 6 : fine) + (large ? 1 : 0)] ?? 'century';
  if (typeof step === 'number') return t + step * direction;
  const { start, end } = periodOf(step, t);
  if (direction === 1) return end;
  return t - start > 1 ? start : periodOf(step, start - 1).start;
}

const COUNT = {
  minute: { de: ['Minute', 'Minuten'], en: ['minute', 'minutes'] },
  hour: { de: ['Stunde', 'Stunden'], en: ['hour', 'hours'] },
  day: { de: ['Tag', 'Tage'], en: ['day', 'days'] },
  month: { de: ['Monat', 'Monate'], en: ['month', 'months'] },
  year: { de: ['Jahr', 'Jahre'], en: ['year', 'years'] },
} as const;

/** "6 Stunden", "12 Tage", "3 Monate", "2,5 Jahre": how much time a window shows. */
export function spanLabel(days: number, locale: Locale): string {
  const years = days / YEAR;
  const [n, unit] =
    days >= 28 && days < 31.6
      ? ([1, 'month'] as const)
      : days < 0.98 / 24
        ? ([Math.max(1, Math.round(days * 1440)), 'minute'] as const)
        : days < 0.98
          ? ([Math.round(days * 24), 'hour'] as const)
          : days < 60
            ? ([Math.round(days), 'day'] as const)
            : years < 0.98
              ? ([Math.round(days / MONTH), 'month'] as const)
              : ([years < 9.95 ? Math.round(years * 10) / 10 : Math.round(years), 'year'] as const);
  return `${n.toLocaleString(locale)} ${COUNT[unit][locale][n === 1 ? 0 : 1]}`;
}

/** First and last date of a window. A year or a month that is over ends on its last day. */
export function edges(
  window: TimeWindow,
  extent: TimeWindow,
  locale: Locale,
  zone?: Local,
): [first: string, last: string] {
  // Hours do not matter here.
  const resolution = resolutionFor(Math.max(10, spanOf(window)), 0);
  return [
    short(Math.max(window.start, extent.start) + 0.01, resolution, locale, zone),
    short(Math.min(window.end, extent.end) - 0.01, resolution, locale, zone),
  ];
}

const RANGE = /^(.+?)(?:\s*[–—]\s*|\s+-\s+|\s+bis\s+|\s+to\s+)(.+)$/i;
/** Two years with a plain hyphen. Longer dates use the same hyphen inside of themselves. */
const YEARS = /^(\d{1,4})-(\d{1,4}(?:\D.*)?)$/;

/** Reads "1618–1648", "1939-45", "44 bis 30 v. Chr.", "September 1939 – Mai 1945". */
export function parsePeriod(text: string): TimeWindow | null {
  const found = RANGE.exec(text.trim()) ?? YEARS.exec(text.trim());
  let [first, last] = [found?.[1]?.trim() ?? '', found?.[2]?.trim() ?? ''];
  if (!first || !last) return null;
  const era = BEFORE.exec(last)?.[0];
  if (/^\d+$/.test(first)) {
    if (era) first += era;
    // "1939–45" leaves out what both years have in common.
    else if (/^\d+$/.test(last) && last.length < first.length)
      last = first.slice(0, first.length - last.length) + last;
  }
  const [from, to] = [parseMoment(first), parseMoment(last)];
  if (!from || !to) return null;
  const end = endOf(to);
  return end > from.t ? { start: from.t, end } : null;
}

/** The moment at which a day, a month or a year is over. */
export function endOf({ t, resolution }: { t: Instant; resolution: Resolution }): Instant {
  if (resolution === 'year' || resolution === 'month') return periodOf(resolution, t).end;
  return t + 1;
}

const LIMITS: Record<Resolution, [least: number, most: number]> = {
  year: [YEAR * 3, YEAR * 400],
  month: [60, YEAR * 10],
  day: [3, YEAR],
  minute: [3, YEAR],
};
/** The present span, unless what was asked for could not be read in it. */
export function spanFor(resolution: Resolution, span: number): number {
  const [least, most] = LIMITS[resolution];
  return Math.max(least, Math.min(most, span));
}

/** Goes to a typed date or period. False if it is neither, or not part of the atlas. */
export function travel(atlas: Atlas, text: string): boolean {
  const { clock, manifest } = atlas;
  const { extent } = manifest;
  const moment = parseMoment(text);
  const period = moment ? null : parsePeriod(text);
  // Close to a scene people read the calendar of its time, so they write it too.
  const start = moment ? moment.t - (atlas.zone.get()?.days ?? 0) : period?.start;
  if (start === undefined || start < extent.start || start >= extent.end) return false;
  // Noon, because at midnight nothing has happened yet on that day.
  const t = start + 0.5;
  const { loop } = clock.state.get();
  if (loop && (t < loop.start || t > loop.end)) clock.setLoop(null);
  clock.pause();
  atlas.glideWindow(
    moment ? around(t, spanFor(moment.resolution, spanOf(atlas.aim))) : (period ?? atlas.aim),
  );
  clock.seek(t);
  return true;
}
