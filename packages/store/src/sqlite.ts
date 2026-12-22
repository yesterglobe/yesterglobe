import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parseSpan } from '@atlas/chronology';
import type {
  AtlasRecord,
  Dataset,
  Manifest,
  RecordDetail,
  RecordSummary,
  Source,
  StoryVoice,
} from '@atlas/format';
import type { AtlasStore, StoredAsset, WindowQuery } from './port.ts';

/**
 * `moment` is an R*Tree over space and time together, so "what happened here, then"
 * is one index lookup. The tree stores 32-bit floats and may return near misses;
 * exact bounds are checked against the record table.
 */
export const SCHEMA = `
  CREATE TABLE record (
    rowid INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, dataset TEXT NOT NULL,
    start REAL NOT NULL, finish REAL NOT NULL, salience INTEGER NOT NULL,
    summary TEXT NOT NULL, document TEXT NOT NULL, file TEXT NOT NULL
  ) STRICT;
  CREATE INDEX record_time ON record (salience, start);
  CREATE VIRTUAL TABLE moment USING rtree(rowid, west, east, south, north, start, finish);
  CREATE VIRTUAL TABLE phrase USING fts5(title, summary, content='', tokenize="unicode61 remove_diacritics 2");
  CREATE TABLE relation (source TEXT NOT NULL, target TEXT NOT NULL, type TEXT NOT NULL) STRICT;
  CREATE INDEX relation_source ON relation (source);
  CREATE INDEX relation_target ON relation (target);
  CREATE TABLE source (id TEXT PRIMARY KEY, document TEXT NOT NULL) STRICT;
  CREATE TABLE dataset (id TEXT PRIMARY KEY, document TEXT NOT NULL) STRICT;
  CREATE TABLE asset (name TEXT PRIMARY KEY, mime TEXT NOT NULL, packed INTEGER NOT NULL) STRICT;
  CREATE TABLE voice (id TEXT PRIMARY KEY, document TEXT NOT NULL) STRICT;
  CREATE TABLE media (file TEXT PRIMARY KEY) STRICT;
  CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
`;

type Row = Record<string, string | number>;

export class SqliteStore implements AtlasStore {
  #db: DatabaseSync;
  #folder: string;
  #manifest: Manifest;

  constructor(folder: string) {
    this.#folder = folder;
    this.#db = new DatabaseSync(path.join(folder, 'atlas.db'), { readOnly: true });
    const row = this.#db.prepare(`SELECT value FROM meta WHERE key = 'manifest'`).get() as Row;
    this.#manifest = JSON.parse(String(row.value)) as Manifest;
  }

  manifest(): Manifest {
    return this.#manifest;
  }

  window({
    from,
    to,
    bbox = [-180, -90, 180, 90],
    minSalience = 1,
    kind,
    limit = 2000,
  }: WindowQuery): RecordSummary[] {
    const [west, south, east, north] = bbox;
    // Records without a place are world news: they match any area.
    const everywhere = west <= -180 && south <= -90 && east >= 180 && north >= 90;
    const area = everywhere
      ? ''
      : `AND (r.rowid NOT IN (SELECT rowid FROM moment) OR r.rowid IN (
           SELECT rowid FROM moment WHERE west <= :east AND east >= :west AND south <= :north AND north >= :south
             AND start <= :to AND finish >= :from))`;
    const rows = this.#db
      .prepare(
        `SELECT r.summary FROM record r
         WHERE r.salience >= :salience AND r.start < :to AND r.finish > :from ${area}
           ${kind ? "AND (r.summary ->> 'kind' = :kind OR r.summary ->> 'kind' LIKE :below)" : ''}
         ORDER BY r.salience DESC, r.start LIMIT :limit`,
      )
      .all({
        from,
        to,
        salience: minSalience,
        limit,
        ...(kind ? { kind, below: `${kind}.%` } : {}),
        ...(everywhere ? {} : { west, south, east, north }),
      });
    return rows.map(toSummary);
  }

  record(id: string): RecordDetail | null {
    const row = this.#db
      .prepare('SELECT summary, document, dataset, file FROM record WHERE id = ?')
      .get(id) as Row | undefined;
    if (!row) return null;
    const record = JSON.parse(String(row.document)) as AtlasRecord;
    const dataset = this.#document<Dataset>('dataset', String(row.dataset));
    const sources: Record<string, Source> = {};
    for (const [, key = ''] of String(row.document).matchAll(/"source":"([a-z0-9-]+)"/g)) {
      const source = this.#document<Source>('source', key);
      if (source) sources[key] = source;
    }
    const related = this.#db
      .prepare(
        `SELECT x.type, 'out' AS direction, r.summary FROM relation x JOIN record r ON r.id = x.target WHERE x.source = :id
         UNION ALL
         SELECT x.type, 'in', r.summary FROM relation x JOIN record r ON r.id = x.source WHERE x.target = :id`,
      )
      .all({ id })
      .map((r) => ({
        type: String((r as Row).type),
        direction: (r as Row).direction as 'in' | 'out',
        record: toSummary(r),
      }));
    if (!dataset) throw new Error(`Record ${id} belongs to an unknown dataset`);
    const { title, license, attribution, homepage, origin } = dataset;
    const voice = this.#document<StoryVoice>('voice', id);
    return {
      record,
      summary: toSummary(row),
      time: parseSpan(record.time as Parameters<typeof parseSpan>[0]),
      sources,
      related,
      file: String(row.file),
      dataset: {
        id: dataset.id,
        title,
        license,
        attribution,
        origin,
        ...(homepage ? { homepage } : {}),
      },
      ...(voice ? { voice } : {}),
    };
  }

  documents(dataset: string): AtlasRecord[] {
    return this.#db
      .prepare('SELECT document FROM record WHERE dataset = ? ORDER BY start, id')
      .all(dataset)
      .map((row) => JSON.parse(String((row as Row).document)) as AtlasRecord);
  }

  search(text: string, limit = 12): RecordSummary[] {
    // Every word costs time. Whoever pastes a whole page is not looking for one event.
    const words = new Set(
      text
        .slice(0, 400)
        .normalize('NFKC')
        .match(/[\p{L}\p{N}]+/gu),
    );
    if (words.size === 0) return [];
    const query = [...words]
      .slice(0, 12)
      .map((word) => `"${word}"*`)
      .join(' ');
    return this.#db
      .prepare(
        `SELECT r.summary FROM phrase JOIN record r ON r.rowid = phrase.rowid
         WHERE phrase MATCH ? ORDER BY bm25(phrase, 8.0, 1.0) - r.salience * 0.6 LIMIT ?`,
      )
      .all(query, limit)
      .map(toSummary);
  }

  asset(name: string): StoredAsset | null {
    const row = this.#db.prepare('SELECT mime, packed FROM asset WHERE name = ?').get(name) as
      | Row
      | undefined;
    if (!row) return null;
    const file = path.join(this.#folder, 'assets', name);
    return { file, mime: String(row.mime), packed: row.packed === 1 };
  }

  usesMedia(file: string): boolean {
    return this.#db.prepare('SELECT 1 FROM media WHERE file = ?').get(file) !== undefined;
  }

  close(): void {
    this.#db.close();
  }

  #document<T>(table: 'dataset' | 'source' | 'voice', id: string): T | null {
    const row = this.#db.prepare(`SELECT document FROM ${table} WHERE id = ?`).get(id) as
      | Row
      | undefined;
    return row ? (JSON.parse(String(row.document)) as T) : null;
  }
}

const toSummary = (row: unknown) => JSON.parse(String((row as Row).summary)) as RecordSummary;
