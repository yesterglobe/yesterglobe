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

describe('checks of a scene', () => {
  const at: [number, number] = [13.4, 52.5];
  const way = [at, [13.39, 52.5]];
  const name = { de: 'Nordtor', en: 'North gate' };
  const errors = (scene: object) =>
    inspect(
      only({
        ...record,
        components: {
          ...record.components,
          'x-scene': { time: '1989', ground: 'ground.geojson', ...scene },
        },
      }),
    ).errors.join();
  const gate = (times: object) => errors({ gates: [{ name, at, way, ...times }] });

  it('accepts a gate that lets some through before it opens to all', () => {
    const times = {
      checked: { t: '1989-11-09T21:20+01:00' },
      opened: { t: '1989-11-09T23:30+01:00' },
      passed: [{ time: '1989-11-09T21:20+01:00', people: 100 }],
    };
    expect(gate(times)).toBe('');
  });
  it('lets nobody through a gate that is still shut', () => {
    const opened = { t: '1989-11-09T23:30+01:00' };
    const early = [{ time: '1989-11-09T23:00+01:00', people: 100 }];
    expect(gate({ opened, passed: early })).toContain('people pass North gate before it opens');
    expect(gate({ opened, checked: { t: '1989-11-10' } })).toContain('North gate opens before');
  });
  it('wants a crowd counted in order', () => {
    const counts = [
      { t: '1989-11-09T21:30+01:00', people: 750 },
      { t: '1989-11-09T20:30+01:00', people: 100 },
    ];
    const crowd = { at, along: at, counts, until: '1989-11-09T23:35+01:00' };
    expect(errors({ crowds: [crowd] })).toContain('a crowd goes back in time');
    expect(errors({ crowds: [{ ...crowd, counts: counts.slice(0, 1) }] })).toBe('');
  });
  it('wants one well of an outbreak to be the suspect', () => {
    const well = { id: 'broad-street', name, at };
    const wells = (...suspects: boolean[]) =>
      errors({
        outbreak: {
          houses: 'houses.json',
          streets: 'streets.json',
          wells: suspects.map((suspect, i) => ({ ...well, id: `well-${i}`, suspect })),
        },
      });
    expect(wells(true, false)).toBe('');
    expect(wells(false, false)).toContain('exactly one well');
    expect(wells(true, true)).toContain('exactly one well');
  });
  it('wants a fire to begin once and to burn nothing before that', () => {
    const place = { id: 'bakery', name, at, t: '1989-09-02T01:00Z', what: 'begins' };
    const later = { ...place, id: 'bridge', t: '1989-09-02T07:30Z', what: 'reached' };
    const fire = (...places: object[]) =>
      errors({
        fire: {
          buildings: 'buildings.json',
          houses: { burnt: 13_200 },
          wind: [{ t: '1989-09-02', from: 67, strength: 0.9 }],
          places,
        },
      });
    expect(fire(place, later)).toBe('');
    expect(fire(place, { ...later, what: 'begins' })).toContain('exactly one place');
    expect(fire(place, { ...later, t: '1989-09-01' })).toContain('bridge burns before');
    expect(fire(place, { ...later, id: 'bakery' })).toContain('two places of the fire');
    expect(fire(place, { ...later, short: name })).toContain('both a short and a long text');
  });
  it('wants an eruption to go forward and to reach nobody before it begins', () => {
    const told = { name, at, short: name, text: name };
    const layer = (start: string, end: string) => ({
      ...{ name, what: 'white', depth: 1 },
      time: { start: `1989-09-${start}`, end: `1989-09-${end}` },
    });
    const good = {
      mountain: { name, at },
      buildings: 'buildings.json',
      finds: 'finds.json',
      column: [
        { t: '1989-09-02', km: 0 },
        { t: '1989-09-03', km: 30 },
      ],
      layers: [layer('02', '03'), layer('03', '04')],
      roofs: { from: 0.4, to: 0.6 },
      currents: [{ ...told, id: 'cloud', t: '1989-09-03', minutes: 5 }],
      reached: [{ name, at, id: 'coast', t: '1989-09-03' }],
      places: [{ ...told, id: 'market' }],
    };
    const eruption = (change: object) => errors({ eruption: { ...good, ...change } });
    expect(eruption({})).toBe('');
    expect(eruption({ column: good.column.toReversed() })).toContain('the column goes back');
    expect(eruption({ layers: good.layers.toReversed() })).toContain('before the layer below');
    expect(eruption({ roofs: { from: 0.6, to: 0.4 } })).toContain('the weakest roof');
    expect(eruption({ reached: [{ name, at, id: 'coast', t: '1989-09-01' }] })).toContain(
      'before the mountain breaks out',
    );
    expect(eruption({ places: [{ ...told, id: 'cloud' }] })).toContain('are called "cloud"');
  });
  it('names the field that is wrong', () => {
    expect(errors({ gates: [{ name, at, way }] })).toContain('x-scene.gates.0.opened');
  });
});
