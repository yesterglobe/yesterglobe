import { parseDate } from '@atlas/chronology';
import { expect, it } from 'vitest';
import { inTheirOrder, isStage } from './index.ts';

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

it('keeps the land of a front that is fought on the borders of the whole world', () => {
  const china = (from: string, to: string) => ({
    dataset: 'borders-world',
    entity: 'republic-of-china',
    from: parseDate(from).earliest,
    to: parseDate(to).earliest,
  });
  const theatre = { dataset: 'borders-world', entities: ['republic-of-china'], at: '1944-04-16' };
  expect(isStage(china('1942-01-01', '1944-12-10'), [theatre])).toBe(true);
  expect(isStage(china('1944-12-10', '1945-09-02'), [theatre])).toBe(false);
  expect(isStage(china('1942-01-01', '1944-12-10'), [])).toBe(false);
  expect(isStage({ ...china('1942-01-01', '1944-12-10'), entity: 'tibet' }, [theatre])).toBe(false);
});
