import type { FireFile } from '@atlas/format';

/** A house that was spared has no hour. */
export const NEVER = -1;

/** One colour for each day of the fire. The shader has the same. */
export const DAYS = ['#ffe694', '#ffa83d', '#e65729', '#94213d', '#541f5c'];

export const dayOf = (hour: number): number => Math.floor(hour / 24);

/** The hours of the scene at which the houses caught fire, in order. */
export function hoursOf(fire: FireFile): Float32Array {
  const hours: number[] = [];
  for (let i = 5; i < fire.houses.length; i += 6) {
    const minute = fire.houses[i] ?? NEVER;
    if (minute >= 0) hours.push(minute / 60);
  }
  return Float32Array.from(hours).sort();
}

/** How many numbers of a sorted row are not above a limit. */
export function upTo(row: Float32Array, limit: number): number {
  let [low, high] = [0, row.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((row[middle] ?? 0) <= limit) low = middle + 1;
    else high = middle;
  }
  return low;
}
