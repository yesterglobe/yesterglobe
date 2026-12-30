import {
  formatInstant,
  formatYear,
  fromCivil,
  type Instant,
  type Locale,
  monthName,
  type Resolution,
  toCivil,
} from '@atlas/chronology';
import type { RecordSummary } from '@atlas/format';
import type { Zone } from '../engine/passage.ts';

/** Clock times are in Central European Time, unless a scene has one of its own. */
const ZONE_MINUTES = 60;

/** Names a moment only as precisely as anyone could follow at this pace. */
export function resolutionFor(span: number, speed: number): Resolution {
  if (span > 365 * 40 || speed > 365 * 1.5) return 'year';
  if (span > 365 * 5 || speed > 40) return 'month';
  if (span > 9 || speed > 0.6) return 'day';
  return 'minute';
}

/** Clocks, and with `days` also the calendar, that people had at a place. */
export type Local = Pick<Zone, 'minutes' | 'days'>;
export const CET: Local = { minutes: ZONE_MINUTES };

/** The moment at which our clocks and calendar show what those of the place showed. */
export const localTime = (t: Instant, resolution: Resolution, { minutes, days = 0 }: Local) =>
  t + days + (resolution === 'minute' ? minutes / 1440 : 0);

export const format = (
  t: Instant,
  resolution: Resolution,
  locale: Locale,
  zone: Local = CET,
): string => formatInstant(localTime(t, resolution, zone), resolution, locale);

/** The same with short names of months, for places with little room. */
export function short(
  t: Instant,
  resolution: Resolution,
  locale: Locale,
  zone: Local = CET,
): string {
  const { year, month, day, hour } = toCivil(localTime(t, resolution, zone));
  if (resolution === 'year') return formatYear(year, locale);
  const text = `${monthName(month, locale, true)} ${formatYear(year, locale)}`;
  if (resolution === 'month') return text;
  const date = `${day}${locale === 'de' ? '.' : ''} ${text}`;
  if (resolution === 'day') return date;
  return `${date}, ${String(hour).padStart(2, '0')}:00`;
}

const FINENESS: Resolution[] = ['year', 'month', 'day', 'minute'];

/** When something began, never more precise than the source is. */
export function when(
  { start, precision }: RecordSummary,
  resolution: Resolution,
  locale: Locale,
): string {
  const known = precision === 'century' || precision === 'decade' ? 'year' : precision;
  const use = FINENESS[Math.min(FINENESS.indexOf(known), FINENESS.indexOf(resolution))] ?? 'year';
  return format(start, use, locale);
}

/** "1936–1939", "753 BCE – 476", or a single year. */
export function years(
  { start, end }: Pick<RecordSummary, 'start' | 'end'>,
  locale: Locale,
): string {
  // The end is exclusive: a story that ends with the year must not reach into the next.
  const [first, last] = [toCivil(start).year, toCivil(end - 0.01).year];
  const [from, to] = [formatYear(first, locale), formatYear(last, locale)];
  if (first === last) return from;
  return first > 0 ? `${from}–${to}` : `${from} – ${to}`;
}

/** With `clock` the minute as well, in the time of Greenwich because a link cannot hold a plus. */
export function toIso(t: Instant, clock = false): string {
  const { year, month, day, hour, minute } = toCivil(clock ? t + 1e-6 : t);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${year < 0 ? '-' : ''}${String(Math.abs(year)).padStart(4, '0')}-${two(month)}-${two(day)}${clock ? `T${two(hour)}:${two(minute)}Z` : ''}`;
}

export interface Tick {
  t: Instant;
  label: string;
  major: boolean;
}

const YEAR_STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];
const MONTH_STEPS = [1, 3, 6];
const DAY_STEPS = [1, 2, 5, 10];
/** Minutes. */
const CLOCK_STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 180, 360, 720];

/** Year and month of a count of months, which is negative before our era. */
function monthOf(count: number): [year: number, month: number] {
  const year = Math.floor(count / 12);
  return [year, count - year * 12 + 1];
}

/** Full hours, or parts of them. A new day shows its date instead of "00:00". */
function clockTicks(
  start: Instant,
  end: Instant,
  pixels: number,
  gap: number,
  locale: Locale,
  ahead: number,
): Tick[] {
  const step = CLOCK_STEPS.find((minutes) => (minutes / 1440) * pixels >= gap) ?? 720;
  const zone = ahead / 1440;
  const out: Tick[] = [];
  const first = Math.ceil(((start + zone) * 1440) / step);
  const last = Math.floor(((end + zone) * 1440) / step);
  for (let i = first; i <= last; i++) {
    const local = (i * step) / 1440;
    // A little later, because sums of fractions can end up just before midnight.
    const { month, day, hour, minute } = toCivil(local + 1e-6);
    const name = monthName(month, locale, true);
    const label =
      hour === 0 && minute === 0
        ? `${day}${locale === 'de' ? '.' : ''} ${name}`
        : `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
    out.push({ t: local - zone, label, major: true });
  }
  return out;
}

/** Round dates for a scale, at least `gap` pixels apart. */
export function ticks(
  start: Instant,
  end: Instant,
  width: number,
  gap: number,
  locale: Locale,
  { minutes, days: ahead = 0 }: Local = CET,
): Tick[] {
  // Round dates are those that people wrote there.
  if (ahead !== 0)
    return ticks(start + ahead, end + ahead, width, gap, locale, { minutes }).map((tick) => ({
      ...tick,
      t: tick.t - ahead,
    }));
  const pixels = width / (end - start);
  const out: Tick[] = [];
  const first = toCivil(start);
  const last = toCivil(end);

  if (pixels / 2 >= gap) return clockTicks(start, end, pixels, gap, locale, minutes);
  const days = DAY_STEPS.find((d) => d * pixels >= gap);
  if (days !== undefined) {
    const small = pixels >= 9 ? 1 : days;
    for (let m = first.year * 12 + first.month - 1; m <= last.year * 12 + last.month - 1; m++) {
      const [year, month] = monthOf(m);
      const base = fromCivil(year, month);
      const next = fromCivil(...monthOf(m + 1));
      for (let d = 0; base + d < next; d += small) {
        const t = base + d;
        if (t < start - 1 || t > end) continue;
        // The tick at the end of a long month would touch the first of the next one.
        const major = d % days === 0 && (d === 0 || next - t >= days * 0.7);
        const name = monthName(month, locale, true);
        const label =
          d === 0
            ? `${name} ${formatYear(year, locale)}`
            : locale === 'de'
              ? `${d + 1}. ${name}`
              : `${d + 1} ${name}`;
        out.push({ t, label: major ? label : '', major });
      }
    }
    return out;
  }
  const months = MONTH_STEPS.find((n) => n * 30.4 * pixels >= gap);
  if (months !== undefined) {
    for (let m = first.year * 12; m <= last.year * 12 + 11; m++) {
      const [year, month] = monthOf(m);
      const t = fromCivil(year, month);
      const major = (month - 1) % months === 0;
      if (t >= start && t <= end && (major || 30.4 * pixels > 7)) {
        out.push({
          t,
          label: major
            ? month === 1
              ? formatYear(year, locale)
              : monthName(month, locale, true)
            : '',
          major,
        });
      }
    }
    return out;
  }
  const step = YEAR_STEPS.find((y) => y * 365.25 * pixels >= gap) ?? 1000;
  const small = step >= 10 ? step / 10 : step === 5 ? 1 : step / 2;
  const use = small >= 1 && small * 365.25 * pixels > 7 ? small : step;
  for (let y = Math.floor(first.year / step) * step - step; y <= last.year + step; y += use) {
    // Round years before our era are round when counted backwards: 500 BCE is year -499.
    const year = y > 0 ? y : y === 0 ? 1 : y + 1;
    const t = fromCivil(year);
    if (t < start || t > end) continue;
    const major = y % step === 0;
    out.push({ t, label: major ? formatYear(year, locale) : '', major });
  }
  return out;
}

export interface Rate {
  days: number;
  label: (locale: Locale) => string;
}
const unit =
  (n: number, one: Record<Locale, string>, many: Record<Locale, string>) => (locale: Locale) =>
    `${n.toLocaleString(locale)} ${n === 1 ? one[locale] : many[locale]}`;
const YEAR = 365.2425;
export const RATES: Rate[] = [
  {
    days: 5 / 1440,
    label: unit(5, { de: 'Minute', en: 'minute' }, { de: 'Minuten', en: 'minutes' }),
  },
  { days: 1 / 24, label: unit(1, { de: 'Stunde', en: 'hour' }, { de: 'Stunden', en: 'hours' }) },
  { days: 0.25, label: unit(6, { de: 'Stunde', en: 'hour' }, { de: 'Stunden', en: 'hours' }) },
  { days: 1, label: unit(1, { de: 'Tag', en: 'day' }, { de: 'Tage', en: 'days' }) },
  { days: 7, label: unit(1, { de: 'Woche', en: 'week' }, { de: 'Wochen', en: 'weeks' }) },
  { days: YEAR / 12, label: unit(1, { de: 'Monat', en: 'month' }, { de: 'Monate', en: 'months' }) },
  { days: YEAR, label: unit(1, { de: 'Jahr', en: 'year' }, { de: 'Jahre', en: 'years' }) },
  { days: YEAR * 10, label: unit(10, { de: 'Jahr', en: 'year' }, { de: 'Jahre', en: 'years' }) },
  { days: YEAR * 50, label: unit(50, { de: 'Jahr', en: 'year' }, { de: 'Jahre', en: 'years' }) },
  { days: YEAR * 200, label: unit(200, { de: 'Jahr', en: 'year' }, { de: 'Jahre', en: 'years' }) },
];

/** Marks a year before our era. */
export const BEFORE = /\s*(v\.?\s*chr\.?|v\.?\s*u\.?\s*z\.?|bce?)$/i;
const AFTER = /\s*(n\.?\s*chr\.?|n\.?\s*u\.?\s*z\.?|ad|ce)$/;

/** Reads "1648", "44 v. Chr.", "3.9.1939", "1939-09-03", "September 1939", "15. März 44 v. Chr.". */
export function parseMoment(text: string): { t: Instant; resolution: Resolution } | null {
  const s = text.trim().toLowerCase();
  const before = BEFORE.test(s);
  const rest = s.replace(before ? BEFORE : AFTER, '');
  // There is no year 0 in writing. 1 BCE is the year 0 of our count.
  const yearOf = (digits = '') => (before ? 1 - Number(digits) : Number(digits));
  let m = /^(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{1,4})$/.exec(rest);
  if (m) return valid(yearOf(m[3]), Number(m[2]), Number(m[1]));
  m = /^(\d{1,4})$/.exec(rest);
  if (m) return Number(m[1]) === 0 ? null : valid(yearOf(m[1]));
  m = /^(-?\d{4})-(\d{1,2})(?:-(\d{1,2}))?$/.exec(s);
  if (m) return valid(Number(m[1]), Number(m[2]), m[3] ? Number(m[3]) : undefined);
  m = /^(-\d{1,4})$/.exec(s);
  if (m) return valid(Number(m[1]));
  m = /^(?:(\d{1,2})\.?\s+)?([a-zä]+)\.?\s+(\d{1,4})$/.exec(rest);
  if (m) {
    for (const locale of ['de', 'en'] as const) {
      for (let month = 1; month <= 12; month++) {
        const name = monthName(month, locale).toLowerCase();
        if ((m[2]?.length ?? 0) >= 3 && name.startsWith(m[2] ?? '')) {
          return valid(yearOf(m[3]), month, m[1] ? Number(m[1]) : undefined);
        }
      }
    }
  }
  return null;
}

function valid(
  year: number,
  month?: number,
  day?: number,
): { t: Instant; resolution: Resolution } | null {
  if (month !== undefined && (month < 1 || month > 12)) return null;
  const t = fromCivil(year, month ?? 1, day ?? 1);
  // A day that did not exist, 30 February or 10 October 1582, would end up as another one.
  if (day !== undefined && toCivil(t).day !== day) return null;
  return { t, resolution: day ? 'day' : month ? 'month' : 'year' };
}
