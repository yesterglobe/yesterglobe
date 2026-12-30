import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import { brotliCompress, constants } from 'node:zlib';
import {
  fromGregorian,
  type Instant,
  type Locale,
  ONGOING,
  parseDate,
  parseSpan,
  type SpanInput,
} from '@atlas/chronology';
import {
  type AssetInfo,
  type ComponentName,
  decodePack,
  FORMAT_VERSION,
  type FrontMeta,
  type Manifest,
  type RecordSummary,
  type StoryVoice,
  type TerritoriesMeta,
  type VoiceModel,
  type WeatherMeta,
} from '@atlas/format';
import { SCHEMA } from '@atlas/store';
import { check } from '../check.ts';
import { openSea } from '../geo/sea.ts';
import { type Atlas, type LoadedRecord, loadAtlas } from '../load.ts';
import { BUILD_DIR, CACHE_DIR, DATASETS_DIR, VOICE_DIR } from '../paths.ts';
import { takes } from '../voice/takes.ts';
import { buildBasemap, readLands } from './basemap.ts';
import { buildFront, chapterOf, winsBack } from './front.ts';
import { buildScene } from './scene.ts';
import { buildSinking } from './sinking.ts';
import { buildTerritories, type TerritoryBuild, type TerritoryRow } from './territories.ts';
import { buildVoyage } from './voyage.ts';

interface AssetFile {
  name: string;
  mime: string;
  /** Sound is compressed already, everything else gets a Brotli version. */
  packed: boolean;
}

const compress = promisify(brotliCompress);

/** Compiles data/ into build/atlas: one database and a folder of immutable assets. */
export async function build(): Promise<boolean> {
  const atlas = await loadAtlas();
  if (!check(atlas)) return false;

  // Build next to the old version and swap at the end, so a running server never sees half of it.
  const target = `${BUILD_DIR}.next`;
  await rm(target, { recursive: true, force: true });
  await mkdir(path.join(target, 'assets'), { recursive: true });
  await mkdir(path.join(CACHE_DIR, 'brotli'), { recursive: true });
  const assets: AssetInfo[] = [];
  const files: AssetFile[] = [];

  async function emit(
    id: string,
    type: AssetInfo['type'],
    bytes: Uint8Array,
    start: Instant | null,
    end: Instant | null,
    more: Pick<AssetInfo, 'closer'> = {},
  ) {
    const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 16);
    const json = type === 'basemap' || type === 'scene' || type === 'voyage' || type === 'sinking';
    const name = `${id}.${hash}.${json ? 'json' : 'apk'}`;
    const file = path.join(target, 'assets', name);
    // Compression at this level is slow and its result only depends on the content.
    const cache = path.join(CACHE_DIR, 'brotli', hash);
    let packed: Uint8Array;
    try {
      packed = await readFile(cache);
    } catch {
      const params = {
        [constants.BROTLI_PARAM_QUALITY]: 10,
        [constants.BROTLI_PARAM_SIZE_HINT]: bytes.byteLength,
      };
      packed = await compress(bytes, { params });
      await writeFile(cache, packed);
    }
    await Promise.all([writeFile(file, bytes), writeFile(`${file}.br`, packed)]);
    files.push({
      name,
      mime: json ? 'application/geo+json' : 'application/octet-stream',
      packed: true,
    });
    assets.push({
      id,
      type,
      url: `/v1/assets/${name}`,
      bytes: packed.byteLength,
      start,
      end,
      ...more,
    });
    console.log(`${id.padEnd(26)} ${(packed.byteLength / 1024).toFixed(0).padStart(6)} KB`);
  }

  const [territories, basemap] = await Promise.all([cachedTerritories(atlas), buildBasemap()]);
  console.log(`territories: ${territories.report}`);
  const jobs = [
    emit('territories', 'territories', territories.pack, territories.start, territories.end),
    ...basemap.map(({ id, bytes }) => emit(id, 'basemap', bytes, null, null)),
  ];
  const { entities } = decodePack<TerritoriesMeta>(
    territories.pack.slice().buffer as ArrayBuffer,
  ).meta;
  // Parts have other tones than their state, and peoples lie on top of it.
  const states = entities.filter((e) => !e.part && !e.people);
  const colors = new Map(states.map((e) => [`${e.dataset}/${e.key}`, e.color]));
  const records = atlas.records.map(({ record }) => record);
  for (const record of records) {
    if (!record.components.advance) continue;
    const { actor, against, theatre } = record.components.advance;
    const regains = winsBack(record, records);
    // An army has the colour of its state on the map.
    const colorOf = (id = '') => {
      const key = id.replace('state:', '');
      const { actors } = atlas.presentation;
      return actors[key] ?? colors.get(`${theatre.dataset}/${key}`) ?? '#c0392b';
    };
    const pack = buildFront(
      record,
      territories.rows,
      colorOf(actor),
      (r) => colors.get(`${r.dataset}/${r.entity}`) ?? '#ffffff',
      colorOf(against[0]),
      regains,
      chapterOf(record, records),
    );
    const { start, end } = decodePack<FrontMeta>(pack.buffer as ArrayBuffer).meta;
    jobs.push(emit(`front-${record.id.replace(':', '-')}`, 'front', pack, start, end));
  }
  for (const loaded of atlas.records) {
    if (loaded.record.components['x-scene'] === undefined) continue;
    const file = await buildScene(loaded);
    const bytes = new TextEncoder().encode(JSON.stringify(file));
    const id = `scene-${file.record.replace(':', '-')}`;
    const { closer } = file.scene;
    jobs.push(emit(id, 'scene', bytes, file.start, file.end, closer > 0 ? { closer } : {}));
  }
  /** Copies a picture and tells its address. A picture is compressed already. */
  const publish = async (file: string) => {
    const bytes = await readFile(file);
    const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 16);
    const { name: base, ext } = path.parse(file);
    const name = `picture-${base}.${hash}${ext}`;
    if (!files.some((f) => f.name === name)) {
      files.push({ name, mime: 'image/webp', packed: false });
      await writeFile(path.join(target, 'assets', name), bytes);
    }
    return `/v1/assets/${name}`;
  };
  for (const loaded of atlas.records) {
    if (loaded.record.components['x-voyage'] === undefined) continue;
    const file = await buildVoyage(loaded, publish);
    const bytes = new TextEncoder().encode(JSON.stringify(file));
    jobs.push(
      emit(`voyage-${file.record.replace(':', '-')}`, 'voyage', bytes, file.start, file.end),
    );
  }
  for (const loaded of atlas.records) {
    if (loaded.record.components['x-sinking'] === undefined) continue;
    const file = buildSinking(loaded);
    const bytes = new TextEncoder().encode(JSON.stringify(file));
    jobs.push(
      emit(`sinking-${file.record.replace(':', '-')}`, 'sinking', bytes, file.start, file.end),
    );
  }
  for (const dataset of atlas.datasets) {
    for (const content of dataset.contents) {
      if (content.type !== 'weather') continue;
      const bytes = new Uint8Array(
        await readFile(path.join(DATASETS_DIR, dataset.id, content.path)),
      );
      const { start, days } = decodePack<WeatherMeta>(bytes.buffer as ArrayBuffer).meta;
      jobs.push(emit(dataset.id, 'weather', bytes, start, start + days));
    }
  }
  await Promise.all(jobs);
  const voices = await copyVoices(atlas, path.join(target, 'assets'), files);
  assets.sort((a, b) => a.id.localeCompare(b.id));

  const summaries = atlas.records.map(summarise);
  const manifest: Manifest = {
    format: FORMAT_VERSION,
    revision: createHash('sha256')
      .update(JSON.stringify([atlas.records, assets, atlas.voices, [...voices.values()]]))
      .digest('hex')
      .slice(0, 12),
    extent: { start: territories.start, end: fromGregorian(new Date().getUTCFullYear() + 1) },
    counts: { records: summaries.length, territories: territories.count },
    kinds: atlas.kinds,
    presentation: atlas.presentation,
    datasets: atlas.datasets.map(({ contents: _, ...dataset }) => dataset),
    assets,
    stories: inTheirOrder(summaries.filter((s) => s.has.includes('story'))),
    voices: { de: credit(atlas.voices.de), en: credit(atlas.voices.en) },
    density: density(summaries, territories.start, ONGOING),
  };
  writeDatabase(path.join(target, 'atlas.db'), atlas, summaries, files, voices, manifest);

  await rm(`${BUILD_DIR}.old`, { recursive: true, force: true });
  await rename(BUILD_DIR, `${BUILD_DIR}.old`).catch(() => {});
  await rename(target, BUILD_DIR);
  await rm(`${BUILD_DIR}.old`, { recursive: true, force: true });
  return true;
}

/** A story often looks back before it begins, so its place is where it ends. */
export const inTheirOrder = <T extends { start: number; end: number }>(stories: T[]): T[] =>
  stories.toSorted((a, b) => a.end - b.end || a.start - b.start);

/** Puts the recordings next to the other assets and notes which sentence each belongs to. */
async function copyVoices(
  atlas: Atlas,
  folder: string,
  files: AssetFile[],
): Promise<Map<string, StoryVoice>> {
  const voices = new Map<string, StoryVoice>();
  const used = new Set<string>();
  const address = (file: string) => {
    if (!atlas.recordings.has(file)) return null;
    used.add(file);
    return `/v1/assets/${assetName(file)}`;
  };
  for (const { record } of atlas.records) {
    const needed = takes(record, atlas.voices);
    if (!needed) continue;
    const inLanguage = (locale: Locale) =>
      needed[locale].map((step) => step.map((take) => address(take.file)));
    voices.set(record.id, { de: inLanguage('de'), en: inLanguage('en') });
  }
  await Promise.all(
    [...used].map((file) => {
      files.push({ name: assetName(file), mime: 'audio/mpeg', packed: false });
      return copyFile(path.join(VOICE_DIR, file), path.join(folder, assetName(file)));
    }),
  );
  console.log(`voices: ${used.size} sentences`);
  return voices;
}
const assetName = (recording: string) => `voice-${recording.replace('/', '-')}`;
const credit = ({ name, license, attribution, homepage }: VoiceModel) => ({
  name,
  license,
  attribution,
  homepage,
});

/**
 * The topology takes most of the build and rarely changes. Its cache key covers the
 * data, the colours and the code, so a stale result cannot survive.
 */
async function cachedTerritories(atlas: Atlas): Promise<TerritoryBuild> {
  const hash = createHash('sha256');
  const { actors, territoryPalette } = atlas.presentation;
  hash.update(JSON.stringify([actors, territoryPalette, atlas.datasets]));
  for (const file of [
    'territories.ts',
    'handover.ts',
    'union.ts',
    '../geo/rings.ts',
    '../geo/sea.ts',
  ])
    hash.update(await readFile(path.join(import.meta.dirname, file)));
  // A divided state is named after its record.
  const states = atlas.records.filter(({ record }) => record.kind === 'actor.state');
  hash.update(JSON.stringify(states.map(({ record: r }) => [r.id, r.title, r.links?.wikidata])));
  for (const dataset of atlas.datasets) {
    for (const content of dataset.contents) {
      if (content.type !== 'territories') continue;
      const own = content.download ? [] : [content.path];
      const ours = [
        'names.json',
        'names.wikidata.json',
        'years.json',
        'renamed.json',
        'handovers.json',
      ];
      for (const name of [...own, ...ours]) {
        const file = path.join(DATASETS_DIR, dataset.id, name);
        if (existsSync(file)) hash.update(await readFile(file));
      }
    }
  }
  // Only theatres need polygons later. Of the whole world just the rows they name are kept.
  const own = new Set(atlas.datasets.filter((d) => d.priority > 0).map((d) => d.id));
  const wide = atlas.records
    .flatMap(({ record }) => record.components.advance?.theatre ?? [])
    .filter((theatre) => !own.has(theatre.dataset));
  hash.update(JSON.stringify(wide.map((t) => [t.dataset, t.entities, t.at])));
  const folder = path.join(CACHE_DIR, 'territories', hash.digest('hex').slice(0, 24));
  try {
    const rest = JSON.parse(await readFile(path.join(folder, 'build.json'), 'utf8')) as Omit<
      TerritoryBuild,
      'pack'
    >;
    return { ...rest, pack: new Uint8Array(await readFile(path.join(folder, 'pack.apk'))) };
  } catch {
    const { pack, ...rest } = await buildTerritories(atlas, openSea(await readLands()));
    const slim = { ...rest, rows: rest.rows.filter((r) => own.has(r.dataset) || isStage(r, wide)) };
    await mkdir(folder, { recursive: true });
    await writeFile(path.join(folder, 'pack.apk'), pack);
    await writeFile(path.join(folder, 'build.json'), JSON.stringify(slim));
    return { pack, ...slim };
  }
}

/** Whether a front is fought on this land, on the day whose borders it names. */
export function isStage(
  row: Pick<TerritoryRow, 'dataset' | 'entity' | 'from' | 'to'>,
  theatres: { dataset: string; entities: string[]; at: string }[],
): boolean {
  return theatres.some(({ dataset, entities, at }) => {
    if (dataset !== row.dataset || !entities.includes(row.entity)) return false;
    const when = parseDate(at).earliest;
    return row.from <= when && when < row.to;
  });
}

function summarise({ record, dataset }: LoadedRecord): RecordSummary {
  const span = parseSpan(record.time as SpanInput);
  const { place, track, advance } = record.components;
  return {
    id: record.id,
    kind: record.kind,
    title: record.title,
    start: span.start.earliest,
    end: span.end?.latest ?? ONGOING,
    precision: span.start.precision,
    salience: record.salience,
    confidence: record.confidence,
    at: place?.at ?? track?.path[0]?.at ?? advance?.anchors[0]?.at ?? null,
    dataset: dataset.id,
    has: Object.keys(record.components) as ComponentName[],
  };
}

function density(records: RecordSummary[], start: Instant, end: Instant): Manifest['density'] {
  const counts = new Array<number>(2048).fill(0);
  for (const r of records) {
    const i = Math.floor(((r.start - start) / (end - start)) * counts.length);
    if (i >= 0 && i < counts.length) counts[i] = (counts[i] ?? 0) + r.salience;
  }
  return { start, end, counts };
}

function writeDatabase(
  file: string,
  atlas: Atlas,
  summaries: RecordSummary[],
  files: AssetFile[],
  voices: Map<string, StoryVoice>,
  manifest: Manifest,
): void {
  const db = new DatabaseSync(file);
  db.exec(SCHEMA);
  db.exec('BEGIN');
  const record = db.prepare('INSERT INTO record VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
  const moment = db.prepare('INSERT INTO moment VALUES (?, ?, ?, ?, ?, ?, ?)');
  const phrase = db.prepare('INSERT INTO phrase (rowid, title, summary) VALUES (?, ?, ?)');
  const relation = db.prepare('INSERT INTO relation VALUES (?, ?, ?)');
  const media = db.prepare('INSERT OR IGNORE INTO media VALUES (?)');
  atlas.records.forEach(({ record: r, dataset, file }, i) => {
    const s = summaries[i] as RecordSummary;
    const rowid = i + 1;
    record.run(
      rowid,
      r.id,
      dataset.id,
      s.start,
      s.end,
      s.salience,
      JSON.stringify(s),
      JSON.stringify(r),
      // An imported event is one line of a large file, and its number says nothing for long.
      file.replace(/:\d+$/, ''),
    );
    const points = [
      ...(r.components.place ? [r.components.place.at] : []),
      ...(r.components.track?.path.map((p) => p.at) ?? []),
      ...(r.components.advance?.anchors.map((p) => p.at) ?? []),
    ];
    if (points.length > 0) {
      const [lons, lats] = [points.map((p) => p[0]), points.map((p) => p[1])];
      moment.run(
        rowid,
        Math.min(...lons),
        Math.max(...lons),
        Math.min(...lats),
        Math.max(...lats),
        s.start,
        s.end,
      );
    }
    // People also look for the name an encyclopedia uses, and in the language they know it in.
    const names = new Set([...Object.values(r.title), ...Object.values(r.links?.wikipedia ?? {})]);
    phrase.run(rowid, [...names].join(' '), Object.values(r.summary ?? {}).join(' '));
    for (const x of r.components.relations ?? []) relation.run(r.id, x.to, x.type);
    for (const x of r.components.parties ?? []) relation.run(r.id, x.actor, x.role);
    for (const x of r.components.media ?? []) media.run(x.commons);
  });
  const source = db.prepare('INSERT INTO source VALUES (?, ?)');
  for (const s of atlas.sources.values()) source.run(s.id, JSON.stringify(s));
  const dataset = db.prepare('INSERT INTO dataset VALUES (?, ?)');
  for (const d of atlas.datasets) dataset.run(d.id, JSON.stringify(d));
  const asset = db.prepare('INSERT INTO asset VALUES (?, ?, ?)');
  for (const f of files) asset.run(f.name, f.mime, f.packed ? 1 : 0);
  const voice = db.prepare('INSERT INTO voice VALUES (?, ?)');
  for (const [id, urls] of voices) voice.run(id, JSON.stringify(urls));
  db.prepare('INSERT INTO meta VALUES (?, ?)').run('manifest', JSON.stringify(manifest));
  db.exec('COMMIT');
  db.exec('ANALYZE; VACUUM;');
  db.close();
}
