import type { HistoricalDate } from './edtf.ts';
import { type CivilDateTime, type Instant, toCivil } from './instant.ts';

export type Locale = 'de' | 'en';
export type Resolution = 'year' | 'month' | 'day' | 'minute';

const MONTHS: Record<Locale, readonly string[]> = {
  de: 'Januar Februar März April Mai Juni Juli August September Oktober November Dezember'.split(
    ' ',
  ),
  en: 'January February March April May June July August September October November December'.split(
    ' ',
  ),
};
const ERA: Record<Locale, string> = { de: 'v. Chr.', en: 'BCE' };
const CIRCA: Record<Locale, string> = { de: 'um', en: 'c.' };

export function formatYear(astronomicalYear: number, locale: Locale): string {
  return astronomicalYear > 0
    ? String(astronomicalYear)
    : `${1 - astronomicalYear}\u00a0${ERA[locale]}`;
}

export function monthName(month: number, locale: Locale, short = false): string {
  const name = MONTHS[locale][month - 1] ?? '';
  return short && name.length > 4 ? `${name.slice(0, 3)}${locale === 'de' ? '.' : ''}` : name;
}

export function formatCivil(civil: CivilDateTime, resolution: Resolution, locale: Locale): string {
  const { month, day, hour, minute } = civil;
  const year = formatYear(civil.year, locale);
  if (resolution === 'year') return year;
  const name = monthName(month, locale);
  if (resolution === 'month') return `${name} ${year}`;
  const date = locale === 'de' ? `${day}. ${name} ${year}` : `${day} ${name} ${year}`;
  if (resolution === 'day') return date;
  return `${date}, ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

export function formatInstant(
  instant: Instant,
  resolution: Resolution,
  locale: Locale,
  offsetMinutes = 0,
): string {
  return formatCivil(toCivil(instant + offsetMinutes / 1440), resolution, locale);
}

/** Formats a date exactly as precisely as it was recorded, in the calendar of its source. */
export function formatDate(date: HistoricalDate, locale: Locale): string {
  const { precision, qualifier, civil } = date;
  const prefix = qualifier.startsWith('approximate') ? `${CIRCA[locale]} ` : '';
  const suffix = qualifier.endsWith('uncertain') ? ' (?)' : '';
  let text: string;
  if (precision === 'decade') {
    text = locale === 'de' ? `${civil.year}er Jahre` : `${civil.year}s`;
  } else if (precision === 'century') {
    text = locale === 'de' ? `${civil.year / 100 + 1}. Jahrhundert` : `${civil.year}s`;
  } else {
    text = formatCivil(civil, precision, locale);
  }
  return `${prefix}${text}${suffix}`;
}
