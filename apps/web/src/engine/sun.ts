import type { Instant } from '@atlas/chronology';

const RAD = Math.PI / 180;

/**
 * Height of the sun above the horizon in degrees, negative at night. Good to about half a degree,
 * which is two or three minutes at dusk. After the low precision formulas of the Astronomical
 * Almanac, with days counted from the noon that began 1 January 2000.
 */
export function sunAbove(t: Instant, lon: number, lat: number): number {
  const n = t - 10957.5;
  const turn = (x: number) => (((x % 360) + 360) % 360) * RAD;
  const anomaly = turn(357.528 + 0.9856003 * n);
  const ecliptic =
    turn(280.46 + 0.9856474 * n) + (1.915 * Math.sin(anomaly) + 0.02 * Math.sin(2 * anomaly)) * RAD;
  const tilt = (23.439 - 0.0000004 * n) * RAD;
  const ascension = Math.atan2(Math.cos(tilt) * Math.sin(ecliptic), Math.cos(ecliptic));
  const declination = Math.asin(Math.sin(tilt) * Math.sin(ecliptic));
  const hour = turn(280.46062 + 360.98564737 * n + lon) - ascension;
  const sine =
    Math.sin(lat * RAD) * Math.sin(declination) +
    Math.cos(lat * RAD) * Math.cos(declination) * Math.cos(hour);
  return Math.asin(sine) / RAD;
}

/** How dark it is, from 0 by day to 1 when the last light has gone. */
export function darkness(t: Instant, lon: number, lat: number): number {
  const x = Math.max(0, Math.min(1, (4 - sunAbove(t, lon, lat)) / 14));
  return x * x * (3 - 2 * x);
}
