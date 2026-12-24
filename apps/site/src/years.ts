import type { Library } from './library.ts';

/** Years people look for. They have a picture of their own for previews. */
export const YEARS = [
  -1499, -999, -499, -322, -217, -43, 1, 117, 330, 476, 750, 800, 1000, 1100, 1200, 1279, 1300,
  1400, 1453, 1492, 1500, 1600, 1648, 1700, 1789, 1800, 1815, 1850, 1871, 1900, 1914, 1918, 1939,
  1945, 1950, 1960, 1989, 2000,
];
/** So many events of our own make a year worth finding. All others have a page, but nobody is sent there. */
export const ENOUGH = 2;

export function yearsToFind(library: Library): number[] {
  const told = [...library.years].filter(([, events]) => events.length >= ENOUGH);
  return [...new Set([...YEARS, ...told.map(([year]) => year)])].sort((a, b) => a - b);
}
