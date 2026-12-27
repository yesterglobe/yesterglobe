import type { Locale } from '@atlas/chronology';
import { digits, english, german } from './numbers.ts';

export interface Word {
  /** As it is written, with its punctuation. */
  text: string;
  /** As it is said. Empty if the word before already said it. */
  spoken: string;
}
export interface Sentence {
  words: Word[];
  /** What the voice gets. */
  spoken: string;
}
export type Script = Sentence[];

const MONTHS: Record<Locale, RegExp> = {
  de: /^(Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember)\b/,
  en: /^(January|February|March|April|May|June|July|August|September|October|November|December)\b/,
};
/** Words that begin a sentence rather than follow a German ordinal: "gegen 80. Die Republik". */
const OPENERS =
  /^(Der|Die|Das|Den|Dem|Des|Ein|Eine|Einen|Er|Sie|Es|Wir|In|Im|Am|An|Auf|Aus|Bei|Bis|Doch|Und|Aber|Als|Nach|Noch|Nur|Mit|Mehr|Viele|Vor|Von|Zu|Zum|So|Wer|Was|Wo|Wie|Dann|Damit|Danach|Dort|Hier|Trotzdem|Seit)\b/;
const ABBREVIATIONS =
  /^[„“"(]?(z\.|B\.|u\.|a\.|d\.|h\.|ca\.|St\.|Dr\.|Nr\.|v\.|n\.|Chr\.|Mr\.|Mrs\.|No\.|U\.S\.|a\.m\.|p\.m\.)$/;
/** Said differently from how they are written. `\b` alone sees the end of a word in the "á" of "Gaitán." */
const LEXICON: Record<Locale, [RegExp, string][]> = {
  de: [
    [/\bSS\b/g, 'Es-Es'],
    [/(?<!\p{L})ca\./gu, 'circa'],
    [/(?<!\p{L})v\./gu, 'vor'],
    [/(?<!\p{L})n\./gu, 'nach'],
    [/(?<!\p{L})Chr\./gu, 'Christus'],
    [/°/g, ' Grad'],
    [/%/g, ' Prozent'],
  ],
  en: [
    [/\bSS\b/g, 'S S'],
    [/%/g, ' percent'],
  ],
};

/** Splits a text into sentences and words, each with the way it is said. */
export function script(text: string, locale: Locale): Script {
  const sentences: Script = [];
  for (const paragraph of text.split(/\n\s*\n/)) {
    const tokens = paragraph.split(/\s+/).filter(Boolean);
    let from = 0;
    tokens.forEach((token, i) => {
      if (i < tokens.length - 1 && !ends(token, tokens[i + 1] ?? '', locale)) return;
      const words = say(tokens.slice(from, i + 1), locale);
      const spoken = words.map((w) => w.spoken).filter(Boolean);
      sentences.push({ words, spoken: spoken.join(' ') });
      from = i + 1;
    });
  }
  return sentences;
}

/** The heading and the paragraphs of a page. Recordings and captions both count on this order. */
export const page = (heading: string, text: string, locale: Locale): Script[] =>
  [heading, ...text.split(/\n\s*\n/)].map((part) => script(part, locale));

function ends(token: string, next: string, locale: Locale): boolean {
  if (!/[.!?…][“”"»)]*$/.test(token) || ABBREVIATIONS.test(token)) return false;
  return !(locale === 'de' && isOrdinal(token, next));
}

function isOrdinal(token: string, next: string): boolean {
  return /^[„(]?\d{1,2}\.$/.test(token) && next !== '' && !OPENERS.test(next);
}

function say(tokens: string[], locale: Locale): Word[] {
  const rule = locale === 'de' ? sayGerman : sayEnglish;
  const words = tokens.map((text, i): Word => {
    const spoken = rule(text, tokens[i - 1] ?? '', tokens[i + 1] ?? '');
    return { text, spoken: LEXICON[locale].reduce((s, [a, b]) => s.replace(a, b), spoken) };
  });
  // "4:47 Uhr" is said as "vier Uhr siebenundvierzig": the figures have already said the word.
  words.forEach((word, i) => {
    if (locale === 'de' && /^Uhr\b/.test(word.text) && /\d:\d\d$/.test(words[i - 1]?.text ?? ''))
      word.spoken = word.text.slice(3);
  });
  return words;
}

function sayGerman(token: string, before: string, after: string): string {
  if (isOrdinal(token, after)) {
    const stem = german.ordinal(Number.parseInt(token.replace(/\D/g, ''), 10));
    return stem + ending(before, MONTHS.de.test(after));
  }
  return token
    .replace(/(\d{1,2}):(\d\d)/, (_, h: string, m: string) => {
      const hour = Number(h) === 1 ? 'ein' : german.cardinal(Number(h));
      return `${hour} Uhr${Number(m) ? ` ${german.cardinal(Number(m))}` : ''}`;
    })
    .replace(
      /(\d+)-mal/,
      (_, n: string) => `${german.cardinal(Number(n)).replace(/eins$/, 'ein')}mal`,
    )
    .replace(/\d{1,3}(?:\.\d{3})+/, (n) => german.cardinal(Number(n.replaceAll('.', ''))))
    .replace(
      /(\d+),(\d+)/,
      (_, a: string, b: string) => `${german.cardinal(Number(a))} Komma ${digits(b, german)}`,
    )
    .replace(/\d+/g, (n) => (n.length === 4 ? german.year(Number(n)) : german.cardinal(Number(n))));
}

/** "am zehnten Mai", "der zehnte Mai", "zehnter Mai". */
function ending(before: string, month: boolean): string {
  if (before === '' || /^(ein|kein)$/i.test(before)) return 'er';
  if (/^(die|das|eine)$/i.test(before)) return 'e';
  if (/^der$/i.test(before)) return month ? 'e' : 'en';
  return 'en';
}

function sayEnglish(token: string, before: string, after: string): string {
  if (/^\d{1,2}$/.test(token) && MONTHS.en.test(after)) {
    const article = /^the$/i.test(before) ? '' : 'the ';
    return `${article}${english.ordinal(Number(token))} of`;
  }
  return token
    .replace(/(\d{1,2}):(\d\d)/, (_, h: string, m: string) => {
      const minutes = Number(m);
      const tail =
        minutes === 0 ? "o'clock" : `${minutes < 10 ? 'oh ' : ''}${english.cardinal(minutes)}`;
      return `${english.cardinal(Number(h))} ${tail}`;
    })
    .replace(/(\d+)(st|nd|rd|th)\b/, (_, n: string) => english.ordinal(Number(n)))
    .replace(/\d{1,3}(?:,\d{3})+/, (n) => english.cardinal(Number(n.replaceAll(',', ''))))
    .replace(
      /(\d+)\.(\d+)/,
      (_, a: string, b: string) => `${english.cardinal(Number(a))} point ${digits(b, english)}`,
    )
    .replace(/\d+/g, (n) =>
      n.length === 4 || /^BCE?\b/.test(after)
        ? english.year(Number(n))
        : english.cardinal(Number(n)),
    );
}

/** Punctuation makes a voice wait about as long as this many letters take. */
const WAIT: [RegExp, number][] = [
  [/[.!?…:][“”"»)]*$/, 6],
  [/[,;][“”"»)]*$/, 3],
];
const weight = ({ text, spoken }: Word) =>
  spoken.length + (spoken ? 1 : 0) + (WAIT.find(([mark]) => mark.test(text))?.[1] ?? 0);

/** Seconds a calm voice needs for one letter. */
const LETTER = 0.067;

const length = (sentence: Sentence) => sentence.words.reduce((sum, word) => sum + weight(word), 0);

/** About how many seconds it takes to say a sentence. */
export const duration = (sentence: Sentence): number => length(sentence) * LETTER;

/** Which word is being said when this share of a sentence, from 0 to 1, has passed. */
export function wordAt(sentence: Sentence, share: number): number {
  let left = share * length(sentence);
  for (const [i, word] of sentence.words.entries()) {
    left -= weight(word);
    if (left < 0) return i;
  }
  return sentence.words.length - 1;
}

/** Which word a position in `spoken` belongs to. Voices report their progress this way. */
export function wordAtLetter(sentence: Sentence, letter: number): number {
  let end = 0;
  let last = 0;
  for (const [i, word] of sentence.words.entries()) {
    if (!word.spoken) continue;
    last = i;
    end += word.spoken.length + 1;
    if (letter < end) return i;
  }
  return last;
}
