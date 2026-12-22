import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  type AtlasRecord,
  type Dataset,
  DatasetSchema,
  type Kind,
  KindsFile,
  type Presentation,
  PresentationFile,
  RecordSchema,
  type Source,
  SourcesFile,
  type Voices,
  VoicesFile,
} from '@atlas/format';
import type { z } from 'zod';
import { DATA_DIR, DATASETS_DIR, ROOT, VOICE_DIR } from './paths.ts';

export interface LoadedRecord {
  record: AtlasRecord;
  dataset: Dataset;
  file: string;
}

export interface Atlas {
  kinds: Record<string, Kind>;
  presentation: Presentation;
  sources: Map<string, Source>;
  datasets: Dataset[];
  records: LoadedRecord[];
  voices: Voices;
  /** Files in data/voice, such as "de/0f3a….mp3". */
  recordings: Set<string>;
  /** Everything that did not pass its schema, ready to print. */
  problems: string[];
}

/** Reads data/ completely. Broken files are reported together instead of one per run. */
export async function loadAtlas(): Promise<Atlas> {
  const problems: string[] = [];

  async function read<S extends z.ZodType>(
    schema: S,
    file: string,
    text?: string,
  ): Promise<z.infer<S> | null> {
    const where = path.relative(ROOT, file);
    try {
      const result = schema.safeParse(JSON.parse(text ?? (await readFile(file, 'utf8'))));
      if (result.success) return result.data;
      for (const issue of result.error.issues) {
        problems.push(`${where}: ${issue.path.join('.') || '(root)'}: ${issue.message}`);
      }
    } catch (error) {
      problems.push(`${where}: ${error instanceof Error ? error.message : error}`);
    }
    return null;
  }

  const kinds = await read(KindsFile, path.join(DATA_DIR, 'ontology/kinds.json'));
  const presentation = await read(
    PresentationFile,
    path.join(DATA_DIR, 'presentation/presentation.json'),
  );
  const voices = await read(VoicesFile, path.join(VOICE_DIR, 'voices.json'));
  if (!kinds || !presentation || !voices) throw new Error(problems.join('\n'));

  const sources = new Map<string, Source>();
  for (const file of await jsonFiles(path.join(DATA_DIR, 'sources'))) {
    for (const source of (await read(SourcesFile, file))?.sources ?? []) {
      if (sources.has(source.id))
        problems.push(`${path.relative(ROOT, file)}: source "${source.id}" exists twice`);
      sources.set(source.id, source);
    }
  }

  const datasets: Dataset[] = [];
  const records: LoadedRecord[] = [];
  for (const entry of (await readdir(DATASETS_DIR, { withFileTypes: true })).filter((e) =>
    e.isDirectory(),
  )) {
    const folder = path.join(DATASETS_DIR, entry.name);
    const dataset = await read(DatasetSchema, path.join(folder, 'dataset.json'));
    if (!dataset) continue;
    datasets.push(dataset);
    for (const content of dataset.contents) {
      if (content.type !== 'records') continue;
      const location = path.join(folder, content.path);
      if (!existsSync(location)) {
        problems.push(`${path.relative(ROOT, location)}: listed in dataset.json but missing`);
        continue;
      }
      const documents: { file: string; text?: string }[] = location.endsWith('.ndjson')
        ? (await readFile(location, 'utf8'))
            .split('\n')
            .flatMap((text, i) => (text ? [{ file: `${location}:${i + 1}`, text }] : []))
        : (await jsonFiles(location)).map((file) => ({ file }));
      const parsed = await Promise.all(
        documents.map(async ({ file, text }) => ({
          file,
          record: await read(RecordSchema, file, text),
        })),
      );
      for (const { file, record } of parsed) {
        if (record)
          records.push({ record: record as AtlasRecord, dataset, file: path.relative(ROOT, file) });
      }
    }
  }
  return {
    kinds: kinds.kinds,
    presentation,
    sources,
    datasets,
    records: preferCurated(records),
    voices,
    recordings: new Set(
      (await readdir(VOICE_DIR, { recursive: true }))
        .filter((name) => name.endsWith('.mp3'))
        .map((name) => name.replaceAll(path.sep, '/')),
    ),
    problems,
  };
}

/** An imported record steps back when a curated one describes the same Wikidata item. */
function preferCurated(records: LoadedRecord[]): LoadedRecord[] {
  const curated = new Set(
    records.filter((r) => r.dataset.origin === 'curated').map((r) => r.record.links?.wikidata),
  );
  return records.filter(
    ({ record, dataset }) => dataset.origin === 'curated' || !curated.has(record.links?.wikidata),
  );
}

async function jsonFiles(folder: string): Promise<string[]> {
  if (!existsSync(folder)) return [];
  const names = await readdir(folder, { recursive: true });
  return names
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((name) => path.join(folder, name));
}
