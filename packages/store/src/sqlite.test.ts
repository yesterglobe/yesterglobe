import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parseDate } from '@atlas/chronology';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SCHEMA, SqliteStore } from './sqlite.ts';

const events = [
  {
    id: 'e:warsaw',
    title: 'Siege of Warsaw',
    time: ['1939-09-08', '1939-09-28'],
    at: [21, 52.2],
    salience: 5,
  },
  {
    id: 'e:lodz',
    title: 'Fall of Łódź',
    time: ['1939-09-08', '1939-09-08'],
    at: [19.5, 51.8],
    salience: 2,
  },
  {
    id: 'e:tokyo',
    title: 'Meeting in Tokyo',
    time: ['1939-09-10', '1939-09-10'],
    at: [139.7, 35.7],
    salience: 3,
  },
  { id: 'e:war', title: 'World war', time: ['1939-09-01', '1945-09-02'], at: null, salience: 5 },
] as const;

const KINDS: Record<string, string> = { 'e:war': 'event.war', 'e:tokyo': 'actor.state' };

let folder: string;
let store: SqliteStore;

beforeAll(() => {
  folder = mkdtempSync(path.join(tmpdir(), 'atlas-store-'));
  const db = new DatabaseSync(path.join(folder, 'atlas.db'));
  db.exec(SCHEMA);
  db.prepare('INSERT INTO meta VALUES (?, ?)').run(
    'manifest',
    JSON.stringify({ revision: 'test' }),
  );
  const dataset = {
    id: 'd',
    title: { de: 'D', en: 'D' },
    license: 'CC0-1.0',
    attribution: 'A',
    origin: 'curated',
  };
  db.prepare('INSERT INTO dataset VALUES (?, ?)').run('d', JSON.stringify(dataset));
  db.prepare('INSERT INTO source VALUES (?, ?)').run(
    'book',
    JSON.stringify({ id: 'book', title: 'A book' }),
  );
  events.forEach(({ id, title, time: [start, end], at, salience }, i) => {
    const record = {
      id,
      title: { en: title },
      time: { start, end },
      sources: [{ source: 'book' }],
    };
    const span = { start: parseDate(start).earliest, end: parseDate(end).latest };
    db.prepare('INSERT INTO record VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
      i + 1,
      id,
      'd',
      span.start,
      span.end,
      salience,
      JSON.stringify({ id, at, salience, kind: KINDS[id] ?? 'event.battle' }),
      JSON.stringify(record),
      `data/${id}.json`,
    );
    if (at) {
      db.prepare('INSERT INTO moment VALUES (?, ?, ?, ?, ?, ?, ?)').run(
        i + 1,
        at[0],
        at[0],
        at[1],
        at[1],
        span.start,
        span.end,
      );
    }
    db.prepare('INSERT INTO phrase (rowid, title, summary) VALUES (?, ?, ?)').run(i + 1, title, '');
  });
  db.prepare('INSERT INTO relation VALUES (?, ?, ?)').run('e:warsaw', 'e:war', 'part-of');
  db.prepare('INSERT INTO asset VALUES (?, ?, ?)').run('voice-de-1.mp3', 'audio/mpeg', 0);
  const voice = { de: [['/v1/assets/voice-de-1.mp3']], en: [[null]] };
  db.prepare('INSERT INTO voice VALUES (?, ?)').run('e:war', JSON.stringify(voice));
  db.close();
  store = new SqliteStore(folder);
});
afterAll(() => {
  store.close();
  rmSync(folder, { recursive: true });
});

const from = parseDate('1939-09-08').earliest;
const to = parseDate('1939-09-12').latest;
const ids = (records: { id: string }[]) => records.map((r) => r.id).sort();

describe('sqlite store', () => {
  it('finds what overlaps a window, most important first', () => {
    const found = store.window({ from, to });
    expect(ids(found)).toEqual(['e:lodz', 'e:tokyo', 'e:war', 'e:warsaw']);
    expect(found[0]?.salience).toBe(5);
    expect(ids(store.window({ from: to + 30, to: to + 40 }))).toEqual(['e:war']);
  });
  it('narrows by area but keeps what has no place', () => {
    expect(ids(store.window({ from, to, bbox: [14, 49, 24, 55] }))).toEqual([
      'e:lodz',
      'e:war',
      'e:warsaw',
    ]);
  });
  it('narrows by salience', () => {
    expect(ids(store.window({ from, to, minSalience: 4 }))).toEqual(['e:war', 'e:warsaw']);
  });
  it('narrows by kind, including the kinds below it', () => {
    expect(ids(store.window({ from, to, kind: 'event' }))).toEqual(['e:lodz', 'e:war', 'e:warsaw']);
    expect(ids(store.window({ from, to, kind: 'event.battle' }))).toEqual(['e:lodz', 'e:warsaw']);
    expect(store.window({ from, to, kind: 'eve' })).toEqual([]);
  });
  it('returns a record with its sources and relations in both directions', () => {
    expect(store.record('e:warsaw')).toMatchObject({
      sources: { book: { title: 'A book' } },
      related: [{ type: 'part-of', direction: 'out', record: { id: 'e:war' } }],
    });
    expect(store.record('e:war')?.related).toMatchObject([{ direction: 'in' }]);
    expect(store.record('nobody')).toBeNull();
  });
  it('knows in which file a record is written, and hands out a dataset as a whole', () => {
    expect(store.record('e:war')?.file).toBe('data/e:war.json');
    expect(store.documents('d').map((r) => r.id)).toEqual([
      'e:war',
      'e:lodz',
      'e:warsaw',
      'e:tokyo',
    ]);
    expect(store.documents('nothing')).toEqual([]);
  });
  it('knows which recordings belong to a story', () => {
    expect(store.record('e:war')?.voice?.de).toEqual([['/v1/assets/voice-de-1.mp3']]);
    expect(store.record('e:warsaw')).not.toHaveProperty('voice');
    expect(store.asset('voice-de-1.mp3')).toMatchObject({ mime: 'audio/mpeg', packed: false });
    expect(store.asset('../atlas.db')).toBeNull();
  });
  it('searches by prefix and without diacritics', () => {
    expect(ids(store.search('lod'))).toEqual([]);
    expect(ids(store.search('Łód'))).toEqual(['e:lodz']);
    expect(ids(store.search('war sieg'))).toEqual(['e:warsaw']);
    expect(store.search('"); DROP TABLE record; --')).toEqual([]);
    expect(store.search('  ')).toEqual([]);
    expect(ids(store.search('war '.repeat(50_000)))).toEqual(ids(store.search('war')));
  });
});
