import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const cache = vi.hoisted(() => ({ dir: '' }));
vi.mock('./paths.ts', () => ({
  get CACHE_DIR() {
    return cache.dir;
  },
}));
const { download } = await import('./net.ts');

beforeEach(() => {
  cache.dir = mkdtempSync(path.join(tmpdir(), 'atlas-'));
});
afterEach(() => {
  rmSync(cache.dir, { recursive: true });
  vi.unstubAllGlobals();
});

it('downloads a file once, even if two layers ask for it at the same moment', async () => {
  const fetch = vi.fn(async () => new Response('the sea'));
  vi.stubGlobal('fetch', fetch);
  const url = 'https://example.org/ocean.geojson';
  const [low, whole] = await Promise.all([download(url), download(url)]);
  expect(readFileSync(low, 'utf8')).toBe('the sea');
  expect(whole).toBe(low);
  expect(await download(url)).toBe(low);
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('asks again after a download that failed', async () => {
  vi.stubGlobal('fetch', async () => new Response('gone', { status: 404 }));
  const url = 'https://example.org/coast.geojson';
  await expect(download(url)).rejects.toThrow('404');
  vi.stubGlobal('fetch', async () => new Response('the coast'));
  expect(readFileSync(await download(url), 'utf8')).toBe('the coast');
});
