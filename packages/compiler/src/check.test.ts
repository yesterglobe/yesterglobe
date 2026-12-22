import { DatasetSchema, RecordSchema } from '@atlas/format';
import { beforeAll, describe, expect, it } from 'vitest';
import { inspect } from './check.ts';
import { type Atlas, loadAtlas } from './load.ts';

let atlas: Atlas;
beforeAll(async () => {
  atlas = await loadAtlas();
});

/** The real vocabulary with nothing but one record in it. */
function only(record: object): Atlas {
  const dataset = DatasetSchema.parse({
    ...atlas.datasets.find((d) => d.origin === 'curated'),
    id: 'test',
  });
  return {
    ...atlas,
    recordings: new Set(),
    records: [{ record: RecordSchema.parse(record) as never, dataset, file: 'test.json' }],
  };
}
const record = {
  id: 'test:one',
  kind: 'event.battle',
  title: { de: 'Eins', en: 'One' },
  time: '1939-09-01',
  sources: [{ title: 'A book', url: 'https://example.org' }],
  components: { place: { at: [20, 52] } },
};

describe('checks', () => {
  it('finds nothing wrong with the published data', () => {
    expect(atlas.problems).toEqual([]);
    expect(inspect(atlas).errors).toEqual([]);
  });
  it('accepts a complete record', () => {
    expect(inspect(only(record)).errors).toEqual([]);
  });
  it('demands a source for curated records', () => {
    expect(inspect(only({ ...record, sources: [] })).errors.join()).toContain('needs a source');
  });
  it('reports references into nowhere', () => {
    const relations = [{ type: 'part-of', to: 'test:missing' }];
    expect(
      inspect(only({ ...record, components: { ...record.components, relations } })).errors.join(),
    ).toContain('test:missing');
  });
  it('reports unknown kinds', () => {
    expect(inspect(only({ ...record, kind: 'event.nonsense' })).errors.join()).toContain(
      'event.nonsense',
    );
  });
  it('lets people travel by train and ship, but not before there were any', () => {
    const from = (year: string, means: string) =>
      inspect(
        only({
          ...record,
          kind: 'operation.movement',
          time: { start: `${year}-05-01`, end: `${year}-05-02` },
          components: {
            track: {
              means,
              path: [
                { t: `${year}-05-01`, at: [0, 50] },
                { t: `${year}-05-02`, at: [10, 50] },
              ],
            },
          },
        }),
      ).warnings.join();
    expect(from('1940', 'person')).not.toContain('too fast');
    expect(from('1940', 'army')).toContain('too fast');
    expect(from('0940', 'person')).toContain('too fast');
  });
});
