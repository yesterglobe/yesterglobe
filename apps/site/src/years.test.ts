import { expect, test } from 'vitest';
import type { Entry, Library } from './library.ts';
import { eventsAround } from './pages/year.ts';
import { YEARS, yearsToFind } from './years.ts';

const knows = (years: [number, number][]) =>
  ({ years: new Map(years.map(([year, n]) => [year, new Array<Entry>(n)])) }) as unknown as Library;

test('a year with enough events of our own is found, a year with one is not', () => {
  const years = yearsToFind(
    knows([
      [1776, 2],
      [1777, 1],
    ]),
  );
  expect(years).toContain(1776);
  expect(years).not.toContain(1777);
});

test('the years come in order and only once, before our era too', () => {
  const years = yearsToFind(
    knows([
      [-43, 5],
      [-311, 2],
    ]),
  );
  expect(years).toHaveLength(YEARS.length + 1);
  expect(years.indexOf(-311)).toBeGreaterThan(years.indexOf(-322));
  expect(years.indexOf(-311)).toBeLessThan(years.indexOf(-43));
});

test('a year after the last source of borders tells of its own events', () => {
  const store = { window: () => [] } as unknown as Library['store'];
  expect(eventsAround({ store }, 2026)).toMatchObject({ to: 2026 });
  expect(eventsAround({ store }, 1914).to).toBeGreaterThan(1914);
});
