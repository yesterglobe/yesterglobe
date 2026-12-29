import { type APIRequestContext, expect, test } from '@playwright/test';

/**
 * Walks through every page of the site as a search engine would. A dead link, a missing preview or
 * a translation that nobody points to is invisible in a browser and costs readers.
 */
interface PageSeen {
  url: string;
  title: string;
  description: string;
  canonical: string;
  others: Map<string, string>;
  image: string;
  links: string[];
  headings: number;
  data: unknown[];
}

const decode = (text: string) =>
  text.replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&amp;', '&');
const one = (html: string, pattern: RegExp) => decode(pattern.exec(html)?.[1] ?? '');

function read(url: string, html: string): PageSeen {
  const all = (pattern: RegExp) => [...html.matchAll(pattern)];
  return {
    url,
    title: one(html, /<title>([^<]*)<\/title>/),
    description: one(html, /<meta name="description" content="([^"]*)"/),
    canonical: one(html, /<link rel="canonical" href="([^"]*)"/),
    others: new Map(
      all(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)"/g).map(
        ([, lang = '', href = '']) => [lang, href],
      ),
    ),
    image: one(html, /<meta property="og:image" content="([^"]*)"/),
    links: all(/ (?:href|src)="([^"]+)"/g).map(([, href = '']) => decode(href)),
    headings: all(/<h1[ >]/g).length,
    data: all(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g).map(([, json = '']) =>
      JSON.parse(json),
    ),
  };
}

/** Many at once, but not all: the server has one processor. */
async function each<T>(items: Iterable<T>, work: (item: T) => Promise<void>): Promise<void> {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      for (let item = queue.pop(); item !== undefined; item = queue.pop()) await work(item);
    }),
  );
}

async function places(request: APIRequestContext): Promise<string[]> {
  const map = await (await request.get('/sitemap.xml')).text();
  expect(map).toMatch(/<image:loc>[^<]*\/photo\//);
  return [...map.matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, url = '']) => url);
}

test('every page can be found, understood and shared', async ({ request, baseURL }) => {
  // It opens every page there is, more than 3,500, and each new topic brings more of them.
  test.setTimeout(10 * 60_000);
  // The atlas itself is an app and not a page to read.
  const urls = (await places(request)).filter((url) => !url.endsWith('/atlas'));
  expect(urls.length).toBeGreaterThan(500);
  expect(new Set(urls).size).toBe(urls.length);

  const seen = new Map<string, PageSeen>();
  const wrong: string[] = [];
  await each(urls, async (url) => {
    const answer = await request.get(url);
    if (answer.status() !== 200) {
      wrong.push(`${url} answers ${answer.status()}`);
      return;
    }
    seen.set(url, read(url, await answer.text()));
  });

  const titles = new Map<string, string>();
  const targets = new Map<string, string>();
  const images = new Set<string>();
  for (const page of seen.values()) {
    const say = (what: string) => wrong.push(`${page.url} ${what}`);
    if (page.canonical !== page.url) say(`calls itself ${page.canonical}`);
    if (page.title.length < 10 || page.title.length > 80) say(`has the title "${page.title}"`);
    if (titles.has(page.title)) say(`has the same title as ${titles.get(page.title)}`);
    titles.set(page.title, page.url);
    if (page.description.length < 50 || page.description.length > 200)
      say(`has a description of ${page.description.length} characters`);
    if (page.headings !== 1) say(`has ${page.headings} main headings`);
    if (page.data.length === 0) say('has no structured data');
    for (const [lang, url] of page.others)
      if (![...(seen.get(url)?.others.values() ?? [])].includes(page.url))
        say(`names ${url} as ${lang}, but that one does not know it`);
    if (page.image) images.add(page.image);
    else say('has no picture to share');
    for (const link of page.links) {
      const url = new URL(link, page.url);
      if (url.origin === new URL(baseURL ?? '').origin)
        targets.set(url.href.replace(/#.*$/, ''), page.url);
    }
  }
  for (const url of seen.keys()) targets.delete(url);
  await each(targets, async ([target, from]) => {
    // Pictures come from Wikimedia Commons, and their moods should not decide the result.
    if (/\/(v1\/media|photo)\//.test(target)) return;
    const answer = await request.head(target);
    if (answer.status() !== 200) wrong.push(`${from} links to ${target}: ${answer.status()}`);
  });
  await each(images, async (image) => {
    if (image.includes('/photo/')) return;
    const answer = await request.get(image);
    const bytes = await answer.body();
    // WhatsApp leaves out larger ones.
    if (answer.status() !== 200 || bytes.length > 300_000)
      wrong.push(`${image} answers ${answer.status()} with ${bytes.length} bytes`);
  });
  expect(wrong).toEqual([]);
});

test('machines get the same in their own form', async ({ request }) => {
  const robots = await (await request.get('/robots.txt')).text();
  expect(robots).toContain('Sitemap: ');

  const overview = await (await request.get('/llms.txt')).text();
  expect(overview).toMatch(/^# Yesterglobe\n\n> /);
  const [, first = ''] = /\]\((http[^)]+\.md)\)/.exec(overview) ?? [];
  const page = await request.get(first);
  expect(page.headers()['content-type']).toContain('text/markdown');

  const api = await (await request.get('/openapi.json')).json();
  for (const [path, { get }] of Object.entries<{ get: { parameters?: Parameter[] } }>(api.paths)) {
    const query = new URLSearchParams();
    let url = path;
    for (const { name, in: where, schema, required, example } of get.parameters ?? []) {
      const value = String(example ?? schema?.example ?? schema?.examples?.[0] ?? '');
      if (where === 'path') url = url.replace(`{${name}}`, value);
      else if (required) query.set(name, value);
    }
    if (path === '/v1/records') query.set('during', '1939-09');
    const answer = await request.get(`${url}?${query}`);
    expect(answer.status(), `${url}?${query}`).toBe(200);
  }
});
interface Parameter {
  name: string;
  in: string;
  required?: boolean;
  example?: string;
  schema?: { example?: string; examples?: string[] };
}

test('assistants can ask the atlas, in the current protocol and in older ones', async ({
  request,
}) => {
  const version = '2026-07-28';
  const ask = async (method: string, params: object = {}, headers = {}) =>
    request.post('/mcp', { data: { jsonrpc: '2.0', id: 1, method, params }, headers });
  const modern = (method: string, params: { name?: string; arguments?: object } = {}) =>
    ask(
      method,
      { ...params, _meta: { 'io.modelcontextprotocol/protocolVersion': version } },
      {
        'MCP-Protocol-Version': version,
        'Mcp-Method': method,
        ...(params.name ? { 'Mcp-Name': params.name } : {}),
      },
    );
  const use = async (name: string, input: object) =>
    (await (await modern('tools/call', { name, arguments: input })).json()).result;

  const discovered = (await (await modern('server/discover')).json()).result;
  expect(discovered.supportedVersions).toContain(version);
  const old = await ask('initialize', { protocolVersion: '2025-06-18', capabilities: {} });
  expect((await old.json()).result.protocolVersion).toBe('2025-06-18');
  const { tools } = (await (await ask('tools/list')).json()).result;
  expect(tools.map((t: { name: string }) => t.name)).toEqual([
    'search',
    'fetch',
    'what_happened',
    'world_in_year',
  ]);

  const { results } = (await use('search', { query: 'cannae' })).structuredContent;
  expect(results[0]).toMatchObject({ id: 'rome:battle-of-cannae', date: '2 August 216 BCE' });
  const event = (await use('fetch', { id: results[0].id, language: 'de' })).structuredContent;
  expect(event.url).toContain('/de/events/rome/battle-of-cannae');
  expect(event.text).toContain('## Quellen');
  const period = await use('what_happened', { from: '44 BCE', kind: 'event.politics', limit: 1 });
  expect(period.structuredContent.results[0].id).toBe('rome:assassination-of-caesar');
  expect((await use('world_in_year', { year: '1648' })).content[0].text).toContain('Qing Dynasty');
  expect((await use('fetch', { id: 'rome:nothing' })).isError).toBe(true);

  expect((await ask('tools/list', {}, { 'MCP-Protocol-Version': version })).status()).toBe(400);
  expect((await modern('tools/dance')).status()).toBe(404);
  expect((await request.get('/mcp')).status()).toBe(405);
});

test('whoever only asks whether a page exists gets a short answer', async ({ request }) => {
  const story = '/de/stories/ww2/how-the-war-began';
  const [head, page] = [await request.head(story), await request.get(story)];
  expect(head.status()).toBe(200);
  for (const name of ['content-type', 'cache-control', 'link'])
    expect(head.headers()[name]).toBe(page.headers()[name]);
  // A tag is made from the finished page, and that one was not written.
  expect(page.headers().etag).toBeTruthy();
  expect(head.headers().etag).toBeUndefined();
  expect((await request.head('/de/stories/ww2/nothing-like-this')).status()).toBe(404);
});

test('an unknown address says so and leads on', async ({ request }) => {
  const answer = await request.get('/de/events/ww2/never-happened');
  expect(answer.status()).toBe(404);
  const text = await answer.text();
  expect(text).toContain('Diese Seite gibt es nicht');
  expect(text).toContain('<meta name="robots" content="noindex');
});

test('the start page speaks the language of the visitor and leads into the atlas', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Die Geschichte der Welt');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/de\/$/);
  await page.getByLabel('Jahr', { exact: true }).fill('44 v. Chr.');
  await page.getByRole('button', { name: 'Karte zeigen' }).click();
  await expect(page).toHaveURL(/\/de\/years\/44-bce$/);
  await expect(page.locator('svg.map')).toBeVisible();
  await page.getByRole('link', { name: 'Im Atlas ansehen' }).click();
  await expect(page).toHaveURL(/\/atlas#/);
});

test('a link from before there were pages still opens the atlas', async ({ page }) => {
  await page.goto('/#t=1939-09-12&s=30&at=52.00,20.00,5.50');
  await expect(page).toHaveURL(/\/atlas#t=1939-09-12/);
});

for (const width of [360, 768, 1280]) {
  test(`nothing sticks out on a screen of ${width} pixels`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    for (const path of [
      '/de/',
      '/de/stories/rome/rise-and-fall',
      '/de/events/ww2/battle-of-wizna',
      '/de/years/1648',
      '/de/topics/milestones',
      '/de/data',
      '/de/docs',
      '/en/docs/data-format',
      '/en/docs/architecture',
    ]) {
      await page.goto(path, { waitUntil: 'domcontentloaded' });
      const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      expect(over, path).toBeLessThanOrEqual(0);
    }
  });
}

test('an event is found under the name people know', async ({ request }) => {
  const { records } = await (await request.get('/v1/search?q=Louisiana+Purchase')).json();
  expect(records[0].id).toBe('americas:louisiana-purchase');
  const page = await (await request.get('/en/events/americas/louisiana-purchase')).text();
  expect(page).toMatch(/<title>Louisiana Purchase/);
  expect(page).toMatch(/<h1[^>]*>Napoleon sells Louisiana/);
  // What happened comes before what followed from it.
  expect(page).toMatch(/<p class="lead">The United States only want the harbour of New Orleans/);
});

test('a year with events of our own is listed, and its events lead there', async ({ request }) => {
  const years = await (await request.get('/en/years')).text();
  expect(years).toContain('href="/en/years/1776"');
  const party = await (await request.get('/en/events/americas/boston-tea-party')).text();
  expect(party).toContain('href="/en/years/1773"');
  // Which years are too thin to be listed changes with the data, so no year is named here.
  const topic = await (await request.get('/en/topics/americas-to-1783')).text();
  for (const [, event] of [...topic.matchAll(/href="(\/en\/events\/[^"]+)"/g)].slice(0, 30)) {
    const page = await (await request.get(event ?? '')).text();
    for (const [link] of page.matchAll(/href="\/en\/years\/-?\d+"/g)) expect(years).toContain(link);
  }
  const tea = await (await request.get('/en/years/1773')).text();
  expect(tea).toMatch(/<meta name="description" content="[^"]*The Boston Tea Party/);
});

test('no straight line crosses the sea on a printed map', async ({ request }) => {
  const svg = await (await request.get('/en/stories/greece/ancient-greece/5.svg')).text();
  const [, outline = ''] = /<path class="sea" d="([^"]*)"/.exec(svg) ?? [];
  const [, width = 0, height = 0] = (/viewBox="0 0 (\d+) (\d+)"/.exec(svg) ?? []).map(Number);
  const long: string[] = [];
  let lines = 0;
  for (const [, x0, y0, steps = ''] of outline.matchAll(/M(-?\d+) (-?\d+)l([^z]*)z/g)) {
    let [x, y] = [Number(x0), Number(y0)];
    const numbers = [...steps.matchAll(/-?\d+/g)].map(Number);
    for (let i = 0; i < numbers.length; i += 2) {
      const [dx, dy] = [numbers[i] ?? 0, numbers[i + 1] ?? 0];
      lines++;
      // The outline also runs along the edge, a little outside of what can be seen.
      const seen = Math.max(x, x + dx) > 0 && Math.min(x, x + dx) < width;
      const inside = Math.max(y, y + dy) > 0 && Math.min(y, y + dy) < height;
      if (seen && inside && Math.hypot(dx, dy) > width / 8) long.push(`${x} ${y} by ${dx} ${dy}`);
      [x, y] = [x + dx, y + dy];
    }
  }
  expect(lines).toBeGreaterThan(300);
  expect(long).toEqual([]);
});
