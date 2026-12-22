import { spawn } from 'node:child_process';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import type { Atlas } from '../load.ts';
import { download } from '../net.ts';
import { VOICE_DIR } from '../paths.ts';
import { type Take, takes } from './takes.ts';

/** Every sentence of every story, once. */
export function allTakes(atlas: Atlas): Map<string, Take> {
  const all = new Map<string, Take>();
  for (const { record } of atlas.records) {
    for (const take of Object.values(takes(record, atlas.voices) ?? {}).flat(2))
      all.set(take.file, take);
  }
  return all;
}

/** Records what is missing and removes what no sentence needs any more. */
export async function record(atlas: Atlas): Promise<string> {
  const wanted = allTakes(atlas);
  const missing = [...wanted.values()].filter((take) => !atlas.recordings.has(take.file));
  // One language after the other: each already uses every core.
  for (const locale of ['de', 'en'] as const) {
    const own = missing.filter((take) => take.locale === locale);
    if (own.length === 0) continue;
    const { model, config, pace } = atlas.voices[locale];
    await mkdir(path.join(VOICE_DIR, locale), { recursive: true });
    await speak({
      model: await download(model.url, model.sha256),
      config: await download(config.url, config.sha256),
      pace,
      takes: own.map(({ input, file }) => ({ input, file: path.join(VOICE_DIR, file) })),
    });
  }
  const unused = [...atlas.recordings].filter((file) => !wanted.has(file));
  await Promise.all(unused.map((file) => rm(path.join(VOICE_DIR, file))));
  return `${missing.length} recorded, ${unused.length} removed, ${wanted.size} in use`;
}

/** Piper is a Python program under the GPL, so it is called from outside and not a dependency. */
function speak(job: object): Promise<void> {
  const python = process.env.PIPER_PYTHON ?? 'python3';
  const script = path.join(import.meta.dirname, 'speak.py');
  return new Promise((resolve, reject) => {
    const child = spawn(python, ['-I', script], { stdio: ['pipe', 'inherit', 'inherit'] });
    child.on('error', reject);
    child.on('exit', (code) =>
      code === 0
        ? resolve()
        : reject(new Error('The voice could not record. CONTRIBUTING.md says what it needs.')),
    );
    child.stdin.end(JSON.stringify(job));
  });
}
