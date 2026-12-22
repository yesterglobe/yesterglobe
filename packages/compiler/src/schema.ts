import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  DatasetSchema,
  KindsFile,
  PresentationFile,
  RecordSchema,
  SourcesFile,
  VoicesFile,
} from '@atlas/format';
import { z } from 'zod';
import { DATA_DIR } from './paths.ts';

/** JSON Schemas give contributors completion and checks in their editor, without our tools. */
export async function writeSchemas(): Promise<string> {
  const schemas = {
    record: RecordSchema,
    dataset: DatasetSchema,
    sources: SourcesFile,
    kinds: KindsFile,
    presentation: PresentationFile,
    voices: VoicesFile,
  };
  const folder = path.join(DATA_DIR, 'schema');
  await mkdir(folder, { recursive: true });
  for (const [name, schema] of Object.entries(schemas)) {
    const json = z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' });
    await writeFile(path.join(folder, `${name}.schema.json`), `${JSON.stringify(json, null, 2)}\n`);
  }
  return `${Object.keys(schemas).length} schemas in data/schema`;
}
