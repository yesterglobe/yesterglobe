import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { AtlasStore } from '@atlas/store';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { createApp } from './app.ts';
import type { Upstream } from './upstream.ts';

const folder = mkdtempSync(path.join(tmpdir(), 'atlas-api-'));
const file = path.join(folder, 'thing.bin');
writeFileSync(file, 'plain');
writeFileSync(`${file}.br`, 'small');
afterAll(() => rmSync(folder, { recursive: true }));

const store = {
  manifest: () => ({ revision: 'r1' }),
  window: vi.fn(() => []),
  record: (id: string) =>
    id === 'a:b' ? { record: { links: { wikipedia: { en: 'Thing' } } } } : null,
  search: () => [],
  asset: (name: string) =>
    name === 'thing.bin'
      ? { file, mime: 'application/octet-stream', packed: true }
      : name === 'voice.mp3'
        ? { file, mime: 'audio/mpeg', packed: false }
        : null,
  usesMedia: (name: string) => name === 'Known.jpg',
  close: () => {},
};
const upstream = {
  article: vi.fn(async () => ({ text: 'About the thing' })),
  picture: vi.fn(async () => file),
  relief: vi.fn(async () => file),
};
const app = createApp(store as unknown as AtlasStore, upstream as unknown as Upstream);
const get = (url: string, headers = {}) => app.request(url, { headers });

describe('api', () => {
  it.each([
    '/v1/records',
    '/v1/records?from=5&to=1',
    '/v1/records?from=a&to=b',
    '/v1/records?from=0&to=1&bbox=1,2,3',
  ])('rejects %s', async (url) => expect((await get(url)).status).toBe(400));

  it('passes a valid window on, within bounds', async () => {
    const answer = await get('/v1/records?from=0&to=9&bbox=1,2,3,4&salience=99&limit=1e9');
    expect(answer.status).toBe(200);
    expect(store.window).toHaveBeenCalledWith({
      from: 0,
      to: 9,
      bbox: [1, 2, 3, 4],
      minSalience: 5,
      limit: 5000,
    });
  });

  it('has a legal page only if it knows who runs it', async () => {
    expect((await get('/legal')).status).toBe(404);
    expect(await (await get('/v1/manifest')).json()).toEqual({ revision: 'r1' });
    const operator = { name: 'Ada', address: ['Town'], email: 'a@b.org' };
    const known = createApp(
      store as unknown as AtlasStore,
      upstream as unknown as Upstream,
      operator,
    );
    expect(await (await known.request('/v1/manifest')).json()).toMatchObject({ legal: '/legal' });
    expect(await (await known.request('/legal')).text()).toContain('<html lang="de">');
    expect(await (await known.request('/legal?lang=en')).text()).toContain('Legal notice');
  });

  it('serves assets compressed and forever', async () => {
    const small = await get('/v1/assets/thing.bin', { 'Accept-Encoding': 'gzip, br' });
    expect(small.headers.get('Content-Encoding')).toBe('br');
    expect(small.headers.get('Cache-Control')).toContain('immutable');
    expect(await small.text()).toBe('small');
    expect(await (await get('/v1/assets/thing.bin')).text()).toBe('plain');
    const sound = await get('/v1/assets/voice.mp3', { 'Accept-Encoding': 'br' });
    expect(sound.headers.get('Content-Encoding')).toBeNull();
    expect(await sound.text()).toBe('plain');
    expect((await get('/v1/assets/..%2Fatlas.db')).status).toBe(404);
  });

  it('fetches only pictures that the atlas uses', async () => {
    expect((await get('/v1/media/Known.jpg?w=9999')).status).toBe(200);
    expect(upstream.picture).toHaveBeenCalledWith('Known.jpg', 1280);
    expect((await get('/v1/media/Other.jpg')).status).toBe(404);
    expect(upstream.picture).toHaveBeenCalledTimes(1);
  });

  it('asks upstream only for tiles that exist', async () => {
    expect((await get('/v1/relief/3/7/7')).status).toBe(200);
    expect((await get('/v1/relief/3/8/0')).status).toBe(404);
    expect((await get('/v1/relief/13/0/0')).status).toBe(404);
    expect(upstream.relief).toHaveBeenCalledTimes(1);
  });

  it('answers in the language asked for or not at all', async () => {
    expect((await get('/v1/records/a:b/article?lang=en')).status).toBe(200);
    expect((await get('/v1/records/a:b/article?lang=de')).status).toBe(404);
    expect((await get('/v1/records/nobody')).status).toBe(404);
  });
});
