import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Locale } from '@atlas/chronology';
import type { AtlasStore } from '@atlas/store';
import { type Context, Hono } from 'hono';
import { ERUPTION_STYLE } from './eruption.ts';
import { feeds } from './feeds.ts';
import { FIRE_STYLE } from './fire.ts';
import { markdownPath, renderPage, type Surroundings } from './layout.ts';
import { isStory, Library } from './library.ts';
import { MAP_STYLE, standalone } from './map.ts';
import { createMcp } from './mcp.ts';
import { Memory } from './memory.ts';
import { type Page, toMarkdown } from './page.ts';
import { dataPage, datasetPage } from './pages/data.ts';
import { docPage, Shelf } from './pages/docs.ts';
import { eventPage } from './pages/event.ts';
import { homePage } from './pages/home.ts';
import { missingPage } from './pages/missing.ts';
import { storyList, storyPage } from './pages/story.ts';
import { topicList, topicPage } from './pages/topic.ts';
import { FIRST_YEAR, LAST_YEAR, yearList, yearPage } from './pages/year.ts';
import { type Pictures, previewOf } from './photo.ts';
import { QUARTER_STYLE } from './quarter.ts';
import { LOCALES } from './text.ts';
import { readYear, slugToYear, yearToSlug } from './time.ts';
import { othersFirst } from './turns.ts';
import { yearsToFind } from './years.ts';

const STYLE = MAP_STYLE + QUARTER_STYLE + FIRE_STYLE + ERUPTION_STYLE;

export interface SiteOptions {
  /** The repository, for the documents in it. */
  root: string;
  /** The built web app, for the globe on the start page. */
  web: string;
  legal: boolean;
  pictures: Pictures;
}

/** One address of the site. Pages are only written when someone asks for them. */
export interface Place {
  locale: Locale;
  path: string;
  page: () => Page | null;
}

const PUBLIC = path.join(import.meta.dirname, '../public');
const FOREVER = 'public, max-age=31536000, immutable';
const SHORT = 'public, max-age=600';
const HOURS = 'public, max-age=86400';

const MIME: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

/**
 * Pages for everyone who comes from outside: people who search, services that index and models
 * that read. They are written from the same records as the globe, so nothing is said twice.
 */
export function createSite(store: AtlasStore, options: SiteOptions): Hono {
  const files = new Files(options.root);
  const library = new Library(store, (name) => files.share(name));
  const shelf = new Shelf(options.root);
  const places = new Map(listPlaces(library, shelf).map((p) => [p.path, p]));
  const { revision } = library.manifest;
  const app = new Hono();

  const around = (c: Context): Surroundings => ({
    origin: originOf(c),
    manifest: library.manifest,
    file: (name) => files.address(name),
    legal: options.legal,
    globe: globeScript(options.web),
  });

  /** Known places, and beyond them every single year. */
  function find(address: string): Page | null {
    const place = places.get(address);
    if (place) return place.page();
    const [, locale, slug = ''] = /^\/(de|en)\/years\/([^/]+)$/.exec(address) ?? [];
    const year = slugToYear(slug);
    if (!locale || year === null || year < FIRST_YEAR || year > LAST_YEAR) return null;
    return yearPage(library, year, locale as Locale);
  }

  /** A story draws a map for every part, and search engines ask for everything. */
  const recent = new Memory<Written>(20_000_000);
  /** Pages in the making. Whoever asks for one of them waits for the same writing. */
  const making = new Map<string, Promise<Written>>();
  function written(c: Context, page: Page): Written | Promise<Written> {
    const key = `${originOf(c)} ${page.path} ${page.title}`;
    const known = recent.get(key) ?? making.get(key);
    if (known) return known;
    const made = write(page, around(c), revision)
      .then((text) => {
        recent.set(key, text, text.html.length);
        return text;
      })
      .finally(() => making.delete(key));
    making.set(key, made);
    return made;
  }

  async function send(c: Context, page: Page, status: 200 | 404 = 200) {
    const common = {
      'Cache-Control': status === 200 ? SHORT : 'no-cache',
      Link: `<${originOf(c)}${markdownPath(page.path)}>; rel="alternate"; type="text/markdown"`,
    };
    // Whoever only asks whether a page exists gets no text, so no map is drawn for it.
    if (c.req.method === 'HEAD')
      return c.body(null, status, { ...common, 'Content-Type': 'text/html; charset=UTF-8' });
    const { html, tag } = await written(c, page);
    const headers = { ...common, ETag: tag };
    if (status === 200 && c.req.header('If-None-Match')?.replace(/^W\//, '') === tag)
      return c.body(null, 304, headers);
    return c.html(html, status, headers);
  }

  const markdown = (c: Context, page: Page) =>
    c.body(toMarkdown(page, originOf(c)), 200, {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Cache-Control': SHORT,
      // The page itself is what a search should find, not its copy.
      'X-Robots-Tag': 'noindex',
      Link: `<${originOf(c)}${page.path}>; rel="canonical"`,
    });

  // Previews in messengers do not always follow a redirect, so the bare address is a page as well.
  app.get('/', (c) => {
    c.header('Vary', 'Accept-Language');
    const page = find(`/${wantedLocale(c)}/`);
    return page ? send(c, page) : c.notFound();
  });

  app.route('/', feeds([...places.values()], originOf));
  app.route('/mcp', createMcp(library, find, originOf));

  // What a messenger shows for an event: its photo, or the card of its topic if Commons is silent.
  app.get('/photo/:collection/:name', async (c) => {
    const id = `${c.req.param('collection')}:${c.req.param('name')}`;
    const detail = library.entries.get(id)?.detail;
    const name = detail?.record.components.media?.find((m) => m.type === 'image')?.commons;
    if (!detail || !name) return c.notFound();
    const photo = await previewOf(options.pictures, name);
    if (photo)
      return c.body(new Uint8Array(await readFile(photo)), 200, {
        // Commons turns drawings into PNG and leaves these three as they are.
        'Content-Type': /\.(png|svg)$/i.test(name)
          ? 'image/png'
          : /\.(gif|webp)$/i.test(name)
            ? `image/${name.slice(name.lastIndexOf('.') + 1).toLowerCase()}`
            : 'image/jpeg',
        'Cache-Control': HOURS,
      });
    const card =
      files.read(`share/topic-${detail.dataset.id}.en.jpg`) ?? files.read('share/home.en.jpg');
    if (!card) return c.notFound();
    return c.body(card.bytes, 200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-cache' });
  });

  app.get('/site/*', (c) => {
    const name = c.req.path.slice('/site/'.length);
    const file = files.read(name);
    if (!file) return c.notFound();
    const fixed = c.req.query('v') === file.version;
    return c.body(file.bytes, 200, {
      'Content-Type': MIME[path.extname(name)] ?? 'application/octet-stream',
      'Cache-Control': fixed ? FOREVER : SHORT,
      // Pages that check previews load the picture from their own address.
      'Cross-Origin-Resource-Policy': 'cross-origin',
    });
  });

  app.get('/:locale{de|en}/*', (c) => {
    const { path: asked } = c.req;
    const locale = c.req.param('locale') as Locale;
    if (asked === `/${locale}/years`) {
      const typed = c.req.query('year');
      const year = typed === undefined ? null : readYear(typed);
      if (year !== null && year >= FIRST_YEAR && year <= LAST_YEAR)
        return c.redirect(`/${locale}/years/${yearToSlug(year)}`, 302);
    }
    if (asked.endsWith('.md')) {
      const page = find(asked.replace(/index\.md$/, '').replace(/\.md$/, ''));
      return page ? markdown(c, page) : c.notFound();
    }
    if (asked.endsWith('.svg')) {
      // A map belongs to its page. Those of a story are numbered.
      const page = find(asked.replace(/\.svg$/, '')) ?? find(asked.replace(/\/\d+\.svg$/, ''));
      const draw = page?.maps?.get(asked);
      if (!draw) return c.notFound();
      return c.body(standalone(draw(), STYLE), 200, {
        'Content-Type': 'image/svg+xml',
        'Cache-Control': SHORT,
      });
    }
    if (asked.length > 4 && asked.endsWith('/')) return c.redirect(asked.slice(0, -1), 301);
    const page = find(asked);
    if (!page) return send(c, missingPage(library, locale), 404);
    // Who asks for Markdown gets it, at the same address.
    return c.req.header('Accept')?.startsWith('text/markdown') ? markdown(c, page) : send(c, page);
  });
  app.get('/:locale{de|en}', (c) => c.redirect(`${c.req.path}/`, 301));

  app.notFound((c) => send(c, missingPage(library, wantedLocale(c)), 404));
  return app;
}

interface Written {
  html: string;
  tag: string;
}

/** A long story takes a second, a map of it a hundredth. So others have a turn after each map. */
export async function write(page: Page, around: Surroundings, revision: string): Promise<Written> {
  const maps = new Map<string, () => string>();
  for (const [src, draw] of page.maps ?? []) {
    if (maps.size > 0) await othersFirst();
    const svg = draw();
    maps.set(src, () => svg);
  }
  const html = renderPage({ ...page, maps }, around);
  const mark = createHash('sha256').update(html).digest('hex').slice(0, 16);
  return { html, tag: `"${revision}-${mark}"` };
}

/** Everything that is worth finding, in the order in which one would explain the site. */
function listPlaces(library: Library, shelf: Shelf): Place[] {
  const places: Place[] = [];
  for (const locale of LOCALES) {
    const add = (rest: string, page: () => Page | null) =>
      places.push({ locale, path: `/${locale}/${rest}`, page });
    add('', () => homePage(library, locale));
    add('stories', () => storyList(library, locale));
    add('topics', () => topicList(library, locale));
    add('years', () => yearList(library, locale));
    add('data', () => dataPage(library, locale));
    for (const id of library.topics.keys())
      add(`topics/${id}`, () => topicPage(library, id, locale));
    for (const { id } of library.manifest.datasets)
      add(`data/${id}`, () => datasetPage(library, id, locale));
    for (const doc of shelf.docs)
      if (doc.locale === locale)
        add(doc.slug ? `docs/${doc.slug}` : 'docs', () =>
          docPage(library, shelf, locale, doc.slug),
        );
    for (const year of yearsToFind(library))
      add(`years/${yearToSlug(year)}`, () => yearPage(library, year, locale));
    for (const entry of library.entries.values()) {
      if (!entry.path) continue;
      const write = isStory(entry.detail.record) ? storyPage : eventPage;
      add(entry.path, () => write(library, entry, locale));
    }
  }
  return places;
}

/** The address people typed. Behind Caddy the connection to us is plain, but theirs is not. */
export function originOf(c: Context): string {
  const fixed = process.env.ATLAS_URL;
  if (fixed) return fixed.replace(/\/$/, '');
  const url = new URL(c.req.url);
  const scheme =
    c.req.header('X-Forwarded-Proto')?.split(',')[0] === 'https' ? 'https:' : url.protocol;
  return `${scheme}//${url.host}`;
}

function wantedLocale(c: Context): Locale {
  const wanted = (c.req.header('Accept-Language') ?? '')
    .split(',')
    .map((part) => {
      const [tag = '', q] = part.trim().split(';q=');
      return { tag: tag.toLowerCase(), q: q === undefined ? 1 : Number(q) };
    })
    .filter(({ tag }) => /^(de|en)\b/.test(tag))
    .sort((a, b) => b.q - a.q)[0];
  return wanted?.tag.startsWith('de') ? 'de' : 'en';
}

/** The app names its files after their content, and this list says how. */
function globeScript(web: string): string | null {
  if (process.env.ATLAS_GLOBE) return process.env.ATLAS_GLOBE;
  const list = path.join(web, '.vite/manifest.json');
  if (!existsSync(list)) return null;
  const entries = JSON.parse(readFileSync(list, 'utf8')) as Record<string, { file: string }>;
  const entry = entries['src/globe.ts'];
  return entry ? `/${entry.file}` : null;
}

interface FileInMemory {
  bytes: Uint8Array<ArrayBuffer>;
  version: string;
}

/** Style, scripts, fonts and pictures of the site. Few and small enough to stay in memory. */
class Files {
  readonly #files = new Map<string, FileInMemory>();

  constructor(root: string) {
    for (const name of readdirSync(PUBLIC, { recursive: true }).map(String)) {
      const file = path.join(PUBLIC, name);
      if (statSync(file).isFile()) this.#add(name.split(path.sep).join('/'), readFileSync(file));
    }
    for (const [name, source] of Object.entries(FONTS))
      this.#add(name, readFileSync(fileURLToPath(import.meta.resolve(source))));
    const style = this.#files.get('site.css');
    if (style) {
      // The same address as in the head of the page, or browsers load every font twice.
      const text = Buffer.from(style.bytes)
        .toString('utf8')
        .replace(/url\("?\/site\/([a-z0-9.-]+)"?\)/g, (_, name) => `url(${this.address(name)})`);
      this.#add('site.css', Buffer.from(text + STYLE));
    }
    const images = path.join(root, 'docs/images');
    if (existsSync(images))
      for (const name of readdirSync(images))
        this.#add(`docs/${name}`, readFileSync(path.join(images, name)));
  }

  read(name: string): FileInMemory | undefined {
    return this.#files.get(name);
  }

  address(name: string): string {
    const file = this.#files.get(name);
    return file ? `/site/${name}?v=${file.version}` : `/site/${name}`;
  }

  share(name: string): string | null {
    const file = `share/${name}.jpg`;
    return this.#files.has(file) ? this.address(file) : null;
  }

  #add(name: string, content: Uint8Array): void {
    const bytes = new Uint8Array(content);
    const version = createHash('sha256').update(bytes).digest('hex').slice(0, 10);
    this.#files.set(name, { bytes, version });
  }
}

const FONTS = {
  'archivo.woff2': '@fontsource-variable/archivo/files/archivo-latin-wdth-normal.woff2',
  'archivo-ext.woff2': '@fontsource-variable/archivo/files/archivo-latin-ext-wdth-normal.woff2',
  'newsreader.woff2': '@fontsource-variable/newsreader/files/newsreader-latin-wght-normal.woff2',
  'newsreader-ext.woff2':
    '@fontsource-variable/newsreader/files/newsreader-latin-ext-wght-normal.woff2',
};
