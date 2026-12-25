import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { brotliDecompressSync } from 'node:zlib';
import { fromCivil } from '@atlas/chronology';
import type { AtlasStore } from '@atlas/store';
import { Hono } from 'hono';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { createApp, sendFile } from './app.ts';
import type { Upstream } from './upstream.ts';

const folder = mkdtempSync(path.join(tmpdir(), 'atlas-api-'));
const file = path.join(folder, 'thing.bin');
writeFileSync(file, 'plain');
writeFileSync(`${file}.br`, 'small');
afterAll(() => rmSync(folder, { recursive: true }));

const event = {
  id: 'a:b',
  kind: 'event.battle',
  title: { de: 'Schlacht, die', en: 'The "battle"' },
  time: '-0043-03-15',
  salience: 3,
  confidence: 'documented',
  components: { place: { at: [12.5, 41.9] } },
};
const manifest = {
  revision: 'r1',
  datasets: [
    { id: 'small', license: 'CC-BY-4.0', attribution: 'Ada', title: { de: 'Klein', en: 'Small' } },
    { id: 'shapes', license: 'CC0-1.0', attribution: 'Bob', title: { de: 'Form', en: 'Shape' } },
  ],
};
const store = {
  manifest: () => manifest,
  window: vi.fn(() => []),
  documents: (id: string) => (id === 'small' ? [event] : []),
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
    '/v1/records?during=yesterday',
    '/v1/records?during=1939&kind=1;2',
    '/v1/borders',
    '/v1/borders?at=soon',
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
    expect(await (await get('/v1/manifest')).json()).toEqual(manifest);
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

  it('sends text compressed to whoever can read it, and pictures as they are', async () => {
    const files = new Hono()
      .get('/text', (c) => sendFile(c, file, 'text/css', {}))
      .get('/picture', (c) => sendFile(c, file, 'image/png', {}));
    const ask = async (url: string, encoding: string) => {
      const answer = await files.request(url, { headers: { 'Accept-Encoding': encoding } });
      return { how: answer.headers.get('Content-Encoding'), body: await answer.arrayBuffer() };
    };
    const small = await ask('/text', 'gzip, br');
    expect(small.how).toBe('br');
    expect(String(brotliDecompressSync(new Uint8Array(small.body)))).toBe('plain');
    expect((await ask('/text', 'gzip')).how).toBeNull();
    expect((await ask('/picture', 'gzip, br')).how).toBeNull();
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

  it('understands dates as people write them, also before our era', async () => {
    expect((await get('/v1/records?during=-0043-03-15&kind=event')).status).toBe(200);
    expect(store.window).toHaveBeenLastCalledWith(
      expect.objectContaining({
        from: fromCivil(-43, 3, 15),
        to: fromCivil(-43, 3, 16),
        kind: 'event',
      }),
    );
    await get('/v1/records?during=1939-09-01/1939-09-30');
    expect(store.window).toHaveBeenLastCalledWith(
      expect.objectContaining({ from: fromCivil(1939, 9, 1), to: fromCivil(1939, 10, 1) }),
    );
  });

  it('gives whole datasets away in three forms, always with their licence', async () => {
    const list = await (await get('/v1/datasets')).json();
    expect(list.datasets[0].downloads).toContain('/v1/datasets/small.csv');
    expect(list.datasets[1].downloads).toBeUndefined();
    const map = await (await get('/v1/datasets/small.geojson')).json();
    expect(map).toMatchObject({
      license: 'https://creativecommons.org/licenses/by/4.0/',
      attribution: 'Ada',
      features: [{ id: 'a:b', geometry: { type: 'Point', coordinates: [12.5, 41.9] } }],
    });
    const table = await (await get('/v1/datasets/small.csv')).text();
    expect(table).toContain('"The ""battle"""');
    expect(table).toContain('"Schlacht, die"');
    expect(table).toContain('-0043-03-15');
    for (const unknown of ['small.xml', 'shapes.csv', 'nothing.json'])
      expect((await get(`/v1/datasets/${unknown}`)).status).toBe(404);
  });

  it('lets other websites read the data, and describes itself', async () => {
    const answer = await get('/v1/datasets', { Origin: 'https://school.example' });
    expect(answer.headers.get('Access-Control-Allow-Origin')).toBe('*');
    const api = await (await get('/openapi.json')).json();
    expect(api.openapi).toMatch(/^3\.1/);
    expect(Object.keys(api.paths)).toContain('/v1/borders');
  });
});
