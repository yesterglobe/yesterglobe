import { expect, test } from 'vitest';
import { knownName, searchTitles } from './names.ts';

const record = (id: string, en: string, article: string, wikidata = 'Q1') => ({
  id,
  title: { de: en, en },
  links: { ...(wikidata ? { wikidata } : {}), wikipedia: { en: article } },
});

test('an event has the name people look for next to our own', () => {
  const sale = record(
    'americas:louisiana-purchase',
    'Napoleon sells Louisiana',
    'Louisiana Purchase',
  );
  expect(knownName(sale, 'en')).toBe('Louisiana Purchase');
  expect(knownName(sale, 'de')).toBeNull();
  const test = record('milestone:trinity', 'The first atomic bomb', 'Trinity (nuclear test)');
  expect(knownName(test, 'en')).toBe('Trinity');
});

test('a name that our title already has is not repeated', () => {
  expect(knownName(record('a:b', 'The siege of Yorktown', 'Siege of Yorktown'), 'en')).toBeNull();
});

test('an article about something close gives no name', () => {
  const near = record('a:b', 'A sermon in Santo Domingo', 'Antonio de Montesinos', '');
  expect(knownName(near, 'en')).toBeNull();
});

test('words of the perpetrators are not used as a name', () => {
  const crime = record('ww2:comfort-women', 'Sexual slavery by the Japanese army', 'Comfort women');
  expect(knownName(crime, 'en')).toBeNull();
});

test('a title for a search has both names, unless they say the same', () => {
  expect(searchTitles('The gate stays shut', 'Battle of Fallen Timbers')[0]).toBe(
    'Battle of Fallen Timbers: The gate stays shut',
  );
  expect(searchTitles('Bunker Hill', 'Battle of Bunker Hill')[0]).toBe('Battle of Bunker Hill');
  expect(searchTitles('Battle of Kyiv', 'Battle of Kiev')).toEqual(['Battle of Kyiv']);
  expect(searchTitles('The night off Savo: four cruisers sink', 'Battle of Savo Island')[0]).toBe(
    'Battle of Savo Island',
  );
  expect(searchTitles('Treaty of Osimo', null)).toEqual(['Treaty of Osimo']);
});
