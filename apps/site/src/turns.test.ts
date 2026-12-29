import { Hono } from 'hono';
import { expect, test } from 'vitest';
import { feeds } from './feeds.ts';
import { type Place, write } from './index.ts';
import type { Page } from './page.ts';
import { othersFirst } from './turns.ts';

const page = (path: string, maps?: Page['maps']): Page => ({
  locale: 'en',
  path,
  kind: 'story',
  title: 'A long story',
  description: 'It has many maps.',
  heading: 'A long story',
  body: '',
  crumbs: [],
  share: { src: '/site/share/home.en.jpg', alt: '' },
  data: [],
  ...(maps ? { maps } : {}),
});

/** Someone who comes over the network while the server works. They only get in when it lets them. */
async function visitor(app: Hono, path: string): Promise<void> {
  await new Promise((arrived) => setImmediate(arrived));
  expect((await app.request(path)).status).toBe(200);
}

test('a visitor does not wait until all maps of a long story are drawn', async () => {
  let drawn = 0;
  const maps = new Map(
    Array.from({ length: 50 }, (_, i) => [
      `/en/stories/long/${i}.svg`,
      () => {
        drawn++;
        return '<svg class="map"></svg>';
      },
    ]),
  );
  const manifest = { extent: { start: 0, end: 1 } } as never;
  const file = (name: string) => name;
  const around = { origin: 'http://localhost', manifest, file, legal: false, globe: null };
  const story = write(page('/en/stories/long', maps), around, 'r1');
  await visitor(
    new Hono().get('/', (c) => c.text('small')),
    '/',
  );
  expect(drawn).toBeLessThan(10);
  expect((await story).tag).toMatch(/^"r1-[0-9a-f]{16}"$/);
  expect(drawn).toBe(50);
});

test('a visitor does not wait until all pages for the sitemap are written', async () => {
  let written = 0;
  const places = Array.from({ length: 50 }, (_, i): Place => {
    const path = `/en/events/some/${i}`;
    return {
      locale: 'en',
      path,
      page: () => {
        written++;
        return page(path);
      },
    };
  });
  const app = feeds(places, () => 'http://localhost');
  const map = app.request('/sitemap.xml');
  await visitor(app, '/robots.txt');
  expect(written).toBeLessThan(10);
  expect((await (await map).text()).match(/<url>/g)).toHaveLength(51);
  // Asked again, nothing is written again.
  await app.request('/sitemap.xml');
  expect(written).toBe(50);
});

test('ten long works together do one part at a time', async () => {
  let parts = 0;
  const work = async () => {
    for (let i = 0; i < 5; i++) {
      await othersFirst();
      parts++;
    }
  };
  const all = Promise.all(Array.from({ length: 10 }, work));
  const seen: number[] = [];
  while (parts < 50) {
    const before = parts;
    await new Promise((done) => setImmediate(done));
    seen.push(parts - before);
  }
  await all;
  expect(Math.max(...seen)).toBe(1);
});
