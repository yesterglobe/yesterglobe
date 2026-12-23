import { expect, test } from 'vitest';
import { sameThing } from './event.ts';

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
