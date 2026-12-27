import { describe, expect, it } from 'vitest';
import { duration, script, wordAt, wordAtLetter } from './index.ts';

const say = (text: string, locale: 'de' | 'en') => script(text, locale).map((s) => s.spoken);

describe('German', () => {
  it.each([
    ['Am 7. März 1936 beginnt es.', 'Am siebten März neunzehnhundertsechsunddreißig beginnt es.'],
    ['1. September 1939', 'erster September neunzehnhundertneununddreißig'],
    ['Der 3. Oktober ist frei.', 'Der dritte Oktober ist frei.'],
    ['Die 8. Armee kommt.', 'Die achte Armee kommt.'],
    ['Gegen 4:47 Uhr feuert es.', 'Gegen vier Uhr siebenundvierzig feuert es.'],
    ['Fast 1,5 Millionen Soldaten.', 'Fast eins Komma fünf Millionen Soldaten.'],
    ['Mindestens 10.000 Tote.', 'Mindestens zehntausend Tote.'],
    ['Er verschiebt es 29-mal.', 'Er verschiebt es neunundzwanzigmal.'],
    ['Im Jahr 2001 und 1066.', 'Im Jahr zweitausendeins und eintausendsechsundsechzig.'],
    ['Um 44 v. Chr. stirbt er.', 'Um vierundvierzig vor Christus stirbt er.'],
    ['Sie hoffen auf Gaitán.', 'Sie hoffen auf Gaitán.'],
  ])('%s', (written, spoken) => expect(say(written, 'de')).toEqual([spoken]));

  it('tells the end of a sentence from an ordinal', () => {
    expect(say('Mit 569 gegen 80. Die Republik ist am Ende.', 'de')).toHaveLength(2);
    expect(say('Am 10. Mai beginnt es. Dann kommt der 11. Mai.', 'de')).toHaveLength(2);
  });
});

describe('English', () => {
  it.each([
    ['On 7 March 1936 it begins.', 'On the seventh of March nineteen thirty-six it begins.'],
    ['At about 4:47 it fires.', 'At about four forty-seven it fires.'],
    ['Almost 1.5 million soldiers.', 'Almost one point five million soldiers.'],
    ['At least 10,000 dead.', 'At least ten thousand dead.'],
    ['In 1905 and 2001.', 'In nineteen oh five and two thousand and one.'],
    [
      'In 753 BCE, 202 BCE and 44 BCE.',
      'In seven fifty-three BCE, two oh two BCE and forty-four BCE.',
    ],
    ['All 276 people live.', 'All two hundred and seventy-six people live.'],
  ])('%s', (written, spoken) => expect(say(written, 'en')).toEqual([spoken]));
});

it('keeps every written word, so that captions show the text itself', () => {
  const text = 'Am 7. März 1936, um 4:47 Uhr.\n\nDanach „Ruhe“.';
  const words = script(text, 'de').flatMap((s) => s.words.map((w) => w.text));
  expect(words.join(' ')).toBe(text.replace(/\s+/g, ' '));
});

it('gives long words more time than short ones', () => {
  const [sentence] = script('Am dreiundzwanzigsten endet es.', 'de');
  if (!sentence) throw new Error('no sentence');
  expect(wordAt(sentence, 0)).toBe(0);
  expect(wordAt(sentence, 0.5)).toBe(1);
  expect(wordAt(sentence, 1)).toBe(3);
});

it('finds the written word behind a letter of the spoken text', () => {
  const [sentence] = script('Gegen 4:47 Uhr feuert es.', 'de');
  if (!sentence) throw new Error('no sentence');
  const at = (part: string) => wordAtLetter(sentence, sentence.spoken.indexOf(part));
  expect(at('Gegen')).toBe(0);
  expect(at('siebenundvierzig')).toBe(1);
  // "Uhr" has been said with the figures, so nothing points at it.
  expect(at('feuert')).toBe(3);
  expect(wordAtLetter(sentence, 999)).toBe(4);
  expect(duration(sentence)).toBeGreaterThan(2);
});
