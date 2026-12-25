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
  it('believes a fast cruiser, but no ship that outruns it', () => {
    const over = (degrees: number) =>
      inspect(
        only({
          ...record,
          kind: 'operation.movement',
          time: { start: '1945-07-16', end: '1945-07-17' },
          components: {
            track: {
              means: 'naval',
              path: [
                { t: '1945-07-16', at: [-150, 0] },
                { t: '1945-07-17', at: [-150 - degrees, 0] },
              ],
            },
          },
        }),
      ).warnings.join();
    expect(over(10.8)).not.toContain('too fast');
    expect(over(14)).toContain('too fast');
  });
  it('takes places after the end of a front only as its direction', () => {
    const until = (t: string) =>
      inspect(
        only({
          ...record,
          kind: 'operation.campaign',
          time: { start: '1942-11-19', end: '1943-02-02' },
          components: {
            advance: {
              actor: 'test:one',
              against: ['test:one'],
              theatre: { dataset: 'test', entities: ['test:one'], at: '1941-06-21' },
              origin: [
                {
                  t: '1942-11-19',
                  line: [
                    [43, 49],
                    [44, 49],
                  ],
                },
              ],
              anchors: [
                { t: '1942-11-22', at: [43.5, 48.7], place: 'Kalach' },
                { t: '1943-01-23', at: [44.4, 48.8], place: 'Gumrak' },
                { t, at: [39.7, 47.2], place: 'Rostov' },
              ],
              heldUntil: '1943-02-03',
            },
          },
        }),
      ).warnings.join();
    expect(until('1943-02-14')).not.toContain('outside the time');
    expect(until('1953-02-14')).toContain('outside the time');
    expect(until('1942-02-14')).toContain('outside the time');
  });
  it('knows a front that already stands when it begins', () => {
    const taken = (...days: string[]) =>
      inspect(
        only({
          ...record,
          kind: 'operation.campaign',
          time: { start: '1943-02-03', end: '1943-02-04' },
          components: {
            advance: {
              actor: 'test:one',
              against: ['test:one'],
              theatre: { dataset: 'test', entities: ['test:one'], at: '1941-06-21' },
              origin: [
                {
                  t: '1943-02-03',
                  line: [
                    [43, 49],
                    [44, 49],
                  ],
                },
              ],
              anchors: days.map((t, i) => ({ t, at: [43 + i, 48.7], place: `Town ${i}` })),
            },
          },
        }),
      ).warnings.join();
    expect(taken('1941-06-28', '1941-07-16', '1941-09-19')).not.toContain('outside the time');
    expect(taken('1941-06-28', '1941-07-16', '1943-02-03')).toContain('outside the time');
  });
});
