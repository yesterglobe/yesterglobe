import { RecordSchema } from '@atlas/format';
import { beforeAll, describe, expect, it } from 'vitest';
import { inspect } from '../check.ts';
import { type Atlas, loadAtlas } from '../load.ts';
import { spell, takes } from './takes.ts';

const names = { Pétain: 'peːtˈɛ̃', 'de Gaulle': 'də ɡˈoːl', Gaulle: 'ɡˈoːl' };

describe('names', () => {
  it('are spelled in the phonetic alphabet, with the mark that follows them', () => {
    expect(spell('Marschall Pétain, alt, bittet.', names)).toBe(
      'Marschall [[peːtˈɛ̃,]] alt, bittet.',
    );
    expect(spell('Dann kommt de Gaulle.', names)).toBe('Dann kommt [[də ɡˈoːl.]]');
  });
  it('are left alone inside other words', () => {
    expect(spell('Pétains Regierung', names)).toBe('Pétains Regierung');
  });
});

describe('recordings', () => {
  let atlas: Atlas;
  beforeAll(async () => {
    atlas = await loadAtlas();
  });
  const story = (heading: string) =>
    RecordSchema.parse({
      id: 'test:story',
      kind: 'story',
      title: { de: 'Eins', en: 'One' },
      time: '1939-09-01',
      sources: [{ title: 'A book', url: 'https://example.org' }],
      components: {
        story: {
          steps: [heading, 'Ende'].map((title) => ({
            time: { start: '1939-09-01', end: '1939-09-02' },
            seconds: 3,
            view: { center: [20, 52], zoom: 4 },
            heading: { de: title, en: title },
            text: { de: 'Paris fällt. Am 7. März.', en: 'Paris falls.' },
          })),
        },
      },
    }) as never;

  it('may be missing or left over, so that everyone can correct a text', () => {
    const { dataset } = atlas.records.find(({ record }) => record.kind === 'story') ?? {};
    if (!dataset) throw new Error('There is no story');
    const record = story('Anfang');
    const files = Object.values(takes(record, atlas.voices) ?? {})
      .flat(2)
      .map((take) => take.file);
    const check = (recordings: string[]) =>
      inspect({
        ...atlas,
        recordings: new Set(recordings),
        records: [{ record, dataset, file: 'story.json' }],
      });
    expect(check(files)).toEqual({ errors: [], warnings: [] });
    const { errors, warnings } = check([...files.slice(1), 'de/old.mp3']);
    expect(errors).toEqual([]);
    expect(warnings).toEqual([
      expect.stringContaining('1 sentences (de) have no recording yet'),
      expect.stringContaining('1 recordings belong to no sentence any more'),
    ]);
  });

  it('are bound to what can be heard', () => {
    const files = (heading: string, voices = atlas.voices) =>
      (takes(story(heading), voices)?.de ?? []).flat().map((take) => take.file);
    const [before, after] = [files('Anfang'), files('Beginn')];
    expect(before).toHaveLength(6);
    // Only the changed sentence needs a new recording.
    expect(before.filter((file) => !after.includes(file))).toHaveLength(1);
    const german = { ...atlas.voices.de, names: { Paris: 'paːrˈi' } };
    const spelled = files('Anfang', { ...atlas.voices, de: german });
    expect(new Set(before.filter((file) => !spelled.includes(file))).size).toBe(1);
  });
});
