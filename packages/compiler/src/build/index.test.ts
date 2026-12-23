import { parseDate } from '@atlas/chronology';
import { expect, it } from 'vitest';
import { inTheirOrder } from './index.ts';

it('puts a story that looks back behind the ones before it', () => {
  const story = (id: string, from: string, to: string) => ({
    id,
    start: parseDate(from).earliest,
    end: parseDate(to).latest,
  });
  const stories = [
    story('midway', '1937-07-07', '1942-06-30'),
    story('moscow', '1941-06-06', '1942-01-07'),
    story('rome', '-0752-04-21', '0476-12-01'),
    story('poland', '1936-01-20', '1939-10-30'),
  ];
  expect(inTheirOrder(stories).map((s) => s.id)).toEqual(['rome', 'poland', 'moscow', 'midway']);
});
