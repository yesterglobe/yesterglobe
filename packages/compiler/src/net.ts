import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { CACHE_DIR } from './paths.ts';

const USER_AGENT = 'yesterglobe-importer/0.1 (open source history atlas)';

export async function request(url: string, init: RequestInit = {}): Promise<Response> {
  let failure: unknown;
  let pause = 0;
  for (let attempt = 0; attempt < 6; attempt++) {
    if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, pause));
    pause = 1500 * 2 ** attempt;
    try {
      const headers = { 'User-Agent': USER_AGENT, ...init.headers };
      const response = await fetch(url, { ...init, headers, signal: AbortSignal.timeout(180_000) });
      if (response.ok) return response;
      failure = new Error(`${response.status} ${response.statusText} for ${url.slice(0, 160)}`);
      if (response.status < 500 && response.status !== 429) break;
      const wait = Number(response.headers.get('retry-after'));
      if (wait > 0) pause = Math.min(wait, 90) * 1000;
    } catch (error) {
      failure = error;
    }
  }
  throw failure;
}

/** Keeps the answer of an expensive request, so that an interrupted import can resume. */
export async function cached(key: string, load: () => Promise<string>): Promise<string> {
  const file = path.join(CACHE_DIR, 'requests', createHash('sha256').update(key).digest('hex'));
  if (existsSync(file)) return readFile(file, 'utf8');
  const text = await load();
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, text);
  return text;
}

const running = new Map<string, Promise<void>>();

/** Downloads once into .cache/downloads and verifies the checksum if there is one. */
export async function download(url: string, sha256?: string): Promise<string> {
  const name = `${createHash('sha256').update(url).digest('hex').slice(0, 12)}-${path.basename(new URL(url).pathname)}`;
  const file = path.join(CACHE_DIR, 'downloads', name);
  // Two layers of the map come from one file and ask for it at the same moment.
  const load = running.get(file) ?? fetchInto(file, url).finally(() => running.delete(file));
  running.set(file, load);
  await load;
  if (sha256) {
    const actual = createHash('sha256')
      .update(await readFile(file))
      .digest('hex');
    if (actual !== sha256) {
      throw new Error(`Checksum mismatch for ${url}\n  expected ${sha256}\n  got      ${actual}`);
    }
  }
  return file;
}

async function fetchInto(file: string, url: string): Promise<void> {
  if (existsSync(file)) return;
  const bytes = new Uint8Array(await (await request(url)).arrayBuffer());
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(`${file}.part`, bytes);
  await rename(`${file}.part`, file);
}
