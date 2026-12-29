/**
 * The time kernel of the atlas.
 *
 * An `Instant` is a plain number: fractional days since 1970-01-01T00:00Z on the
 * proleptic Gregorian calendar with astronomical year numbering (1 BCE = year 0).
 * Being a number, it can be interpolated, indexed and sent to the GPU as is. It
 * resolves well below a second across the whole range of recorded history.
 */
export type Instant = number;

export interface CivilDate {
  /** Astronomical year: 0 is 1 BCE, -43 is 44 BCE. */
  year: number;
  month: number;
  day: number;
}

export interface CivilDateTime extends CivilDate {
  hour: number;
  minute: number;
}

/** Days since the epoch for a proleptic Gregorian date (H. Hinnant's civil algorithm). */
export function fromGregorian(year: number, month = 1, day = 1): Instant {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yearOfEra = y - era * 400;
  const dayOfYear = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const dayOfEra =
    yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear;
  return era * 146097 + dayOfEra - 719468;
}

export function toGregorian(instant: Instant): CivilDateTime {
  // Rounding to whole seconds first keeps 04:47 from being shown as 04:46.
  const seconds = Math.round(instant * 86400);
  const days = Math.floor(seconds / 86400);
  const secondOfDay = seconds - days * 86400;
  const z = days + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor(
    (doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365,
  );
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const month = mp + (mp < 10 ? 3 : -9);
  return {
    year: yoe + era * 400 + (month <= 2 ? 1 : 0),
    month,
    day: doy - Math.floor((153 * mp + 2) / 5) + 1,
    hour: Math.floor(secondOfDay / 3600),
    minute: Math.floor((secondOfDay % 3600) / 60),
  };
}

/** Days since the epoch for a date written in the Julian calendar. */
export function fromJulian(year: number, month = 1, day = 1): Instant {
  const y = month <= 2 ? year - 1 : year;
  const cycle = Math.floor(y / 4);
  const yearOfCycle = y - cycle * 4;
  const dayOfYear = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  return cycle * 1461 + yearOfCycle * 365 + dayOfYear - 719470;
}

export function toJulian(instant: Instant): CivilDateTime {
  const seconds = Math.round(instant * 86400);
  const days = Math.floor(seconds / 86400);
  const secondOfDay = seconds - days * 86400;
  const z = days + 719470;
  const cycle = Math.floor(z / 1461);
  const dayOfCycle = z - cycle * 1461;
  const yearOfCycle = Math.min(3, Math.floor(dayOfCycle / 365));
  const doy = dayOfCycle - yearOfCycle * 365;
  const mp = Math.floor((5 * doy + 2) / 153);
  const month = mp + (mp < 10 ? 3 : -9);
  return {
    year: yearOfCycle + cycle * 4 + (month <= 2 ? 1 : 0),
    month,
    day: doy - Math.floor((153 * mp + 2) / 5) + 1,
    hour: Math.floor(secondOfDay / 3600),
    minute: Math.floor((secondOfDay % 3600) / 60),
  };
}

const REFORM = fromGregorian(1582, 10, 15);

/** What has not ended yet is stored as if it ended on this day. Never show it to anyone. */
export const ONGOING = fromGregorian(2100);

/**
 * Dates the way historians write them: Julian up to 4 October 1582, Gregorian from
 * 15 October 1582. Hastings was fought on 14 October 1066 in every book; on the
 * Gregorian calendar, which nobody used at the time, that day would be the 20th.
 */
export function fromCivil(year: number, month = 1, day = 1): Instant {
  const reformed = year > 1582 || (year === 1582 && (month > 10 || (month === 10 && day >= 15)));
  return reformed ? fromGregorian(year, month, day) : fromJulian(year, month, day);
}
export function toCivil(instant: Instant): CivilDateTime {
  return instant >= REFORM ? toGregorian(instant) : toJulian(instant);
}

export function daysInMonth(year: number, month: number): number {
  const next = month === 12 ? fromGregorian(year + 1, 1, 1) : fromGregorian(year, month + 1, 1);
  return next - fromGregorian(year, month, 1);
}
