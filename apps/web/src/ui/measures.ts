import type { Locale } from '@atlas/chronology';

/** As exact as anyone can read while it changes: metres near the ground, else three digits or so. */
export function distance(kilometres: number, locale: Locale): string {
  if (kilometres < 1) return `${Math.round(kilometres * 1000).toLocaleString(locale)} m`;
  if (kilometres < 100)
    return `${kilometres.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km`;
  const step = kilometres > 20_000 ? 100 : kilometres > 1000 ? 10 : 1;
  return `${(Math.round(kilometres / step) * step).toLocaleString(locale)} km`;
}

/** Kilometres per second as kilometres per hour, which everybody knows from the road. */
export function pace(perSecond: number, locale: Locale): string {
  const perHour = perSecond * 3600;
  const step = perHour > 1000 ? 10 : 1;
  return `${(Math.round(perHour / step) * step).toLocaleString(locale)} km/h`;
}
