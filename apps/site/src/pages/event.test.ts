import { expect, test } from 'vitest';
import { sameThing, searchText } from './event.ts';

test('a record with a Wikidata id names the same thing elsewhere', () => {
  const links = { wikidata: 'Q1308854', wikipedia: { en: 'La Noche Triste' } };
  expect(sameThing(links, 'en')).toEqual([
    'https://www.wikidata.org/wiki/Q1308854',
    'https://en.wikipedia.org/wiki/La_Noche_Triste',
  ]);
  expect(sameThing(links, 'de')).toEqual(['https://www.wikidata.org/wiki/Q1308854']);
});

test('an article about something close is not called the same thing', () => {
  expect(sameThing({ wikipedia: { en: 'Antonio de Montesinos' } }, 'en')).toEqual([]);
  expect(sameThing(undefined, 'en')).toEqual([]);
});

test('a search result says what happened before it says why it matters', () => {
  const record = {
    summary: { de: '', en: 'A plane with secret papers makes a forced landing in Belgium.' },
    components: {
      narrative: {
        body: { de: '', en: 'Two officers lose their way in fog.\n\nMuch follows.' },
        significance: { de: '', en: 'The Allies felt confirmed in their plan.' },
      },
    },
  };
  expect(searchText(record, 'Mechelen incident, 10 January 1940.', 'en')).toBe(
    'A plane with secret papers makes a forced landing in Belgium. The Allies felt confirmed in their plan.',
  );
});

test('a record of a few words is found with its name and date', () => {
  const record = { summary: { de: '', en: 'Treaty on a border.' }, components: {} };
  expect(searchText(record, 'Treaty of Osimo, 1975.', 'en')).toBe(
    'Treaty of Osimo, 1975. Treaty on a border.',
  );
});
