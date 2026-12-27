import { createHash } from 'node:crypto';
import type { Locale } from '@atlas/chronology';
import type { AtlasRecord, VoiceModel, Voices } from '@atlas/format';
import { page } from '@atlas/speech';

/** One sentence that has to be recorded. */
export interface Take {
  locale: Locale;
  /** What the voice gets: words only, names in the phonetic alphabet. */
  input: string;
  /** Below data/voice. The name depends on everything that can be heard. */
  file: string;
}

const LOCALES: readonly Locale[] = ['de', 'en'];

/** What a story needs, by language, step and sentence. */
export function takes(record: AtlasRecord, voices: Voices): Record<Locale, Take[][]> | null {
  const { story } = record.components;
  if (!story) return null;
  const inLanguage = (locale: Locale) =>
    story.steps.map((step) =>
      page(step.heading[locale] ?? '', step.text[locale] ?? '', locale)
        .flat()
        .map((sentence) => take(sentence.spoken, locale, voices[locale])),
    );
  return Object.fromEntries(LOCALES.map((l) => [l, inLanguage(l)])) as Record<Locale, Take[][]>;
}

function take(spoken: string, locale: Locale, voice: VoiceModel): Take {
  // Without a mark at the end the voice stays up in the air.
  const input = spell(/[.!?…][“”"»)]*$/.test(spoken) ? spoken : `${spoken}.`, voice.names);
  const hash = createHash('sha256')
    .update(JSON.stringify([voice.model.sha256, voice.pace, input]))
    .digest('hex');
  return { locale, input, file: `${locale}/${hash.slice(0, 16)}.mp3` };
}

/**
 * Puts names into the phonetic alphabet, in the brackets that Piper expects. A mark after a
 * name has to move inside, or the voice would not pause there.
 */
export function spell(text: string, names: Record<string, string>): string {
  const pattern = patternOf(names);
  if (!pattern) return text;
  return text.replace(pattern, (_, name: string, mark: string) => `[[${names[name]}${mark}]]`);
}

/** Hundreds of names for thousands of sentences, so each list becomes a pattern only once. */
const patterns = new WeakMap<Record<string, string>, RegExp>();

function patternOf(names: Record<string, string>): RegExp | null {
  const made = patterns.get(names);
  if (made) return made;
  const known = Object.keys(names).sort((a, b) => b.length - a.length);
  if (known.length === 0) return null;
  const any = known.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const pattern = new RegExp(`(?<![\\p{L}\\d])(${any})(?![\\p{L}\\d])([,;:.!?]*)`, 'gu');
  patterns.set(names, pattern);
  return pattern;
}
