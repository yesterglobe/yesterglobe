import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { type Instant, parseSpan } from '@atlas/chronology';
import { originOf } from '@atlas/site';
import type { AtlasStore } from '@atlas/store';
import { type Context, Hono } from 'hono';
import { cors } from 'hono/cors';
import { bordersAt, datasetAs, listDatasets } from './exports.ts';
import { legalPage, type Operator } from './legal.ts';
import { Memory } from './memory.ts';
import { describeApi } from './openapi.ts';
import type { Upstream } from './upstream.ts';

const FOREVER = 'public, max-age=31536000, immutable';
const DAY = 'public, max-age=86400';
const memory = new Memory(64e6);

/**
 * The HTTP surface of the atlas. Read-only: history changes through pull requests,
 * not through the API.
 */
export function createApp(
  store: AtlasStore,
  upstream: Upstream,
  operator: Operator | null = null,
): Hono {
  const app = new Hono();
  const manifest = { ...store.manifest(), ...(operator ? { legal: '/legal' } : {}) };
  const { revision } = manifest;

  app.onError((error, c) => {
    console.error(error);
    return c.json({ error: 'internal' }, 500);
  });
  app.notFound((c) => c.json({ error: 'not found' }, 404));

  // Whoever builds something of their own may ask from their own page. The relief and the pictures
  // are left out: they belong to others, and we only pass them on to our own visitors.
  for (const open of [
    'manifest',
    'records',
    'records/*',
    'search',
    'datasets',
    'datasets/*',
    'borders',
  ])
    app.use(`/v1/${open}`, cors({ origin: '*', allowMethods: ['GET'] }));
  app.use('/openapi.json', cors({ origin: '*', allowMethods: ['GET'] }));

  app.get('/openapi.json', (c) =>
    c.json(describeApi(originOf(c)), 200, { 'Cache-Control': 'public, max-age=3600' }),
  );

  app.get('/v1/manifest', (c) => c.json(manifest, 200, { 'Cache-Control': 'no-cache' }));

  if (operator)
    app.get('/legal', (c) =>
      c.html(legalPage(operator, c.req.query('lang') === 'en' ? 'en' : 'de'), 200, {
        'Cache-Control': 'no-cache',
      }),
    );

  app.get('/v1/records', (c) => {
    const during = c.req.query('during');
    const span = during === undefined ? null : readSpan(during);
    const from = span ? span[0] : Number(c.req.query('from') ?? Number.NaN);
    const to = span ? span[1] : Number(c.req.query('to') ?? Number.NaN);
    if (!Number.isFinite(from) || !Number.isFinite(to) || from >= to) {
      return c.json(
        {
          error:
            during === undefined
              ? 'say when: during=1939-09 or during=1939-09-01/1939-10-06, or from and to in days since 1970 with from < to'
              : 'during must be a date such as 1939, 1939-09, 1939-09-01 or -0043, or two of them with a slash in between',
        },
        400,
      );
    }
    const box = c.req.query('bbox')?.split(',').map(Number);
    if (box && (box.length !== 4 || box.some((n) => !Number.isFinite(n)))) {
      return c.json({ error: 'bbox must be west,south,east,north' }, 400);
    }
    const kind = c.req.query('kind');
    if (kind !== undefined && !/^[a-z-]+(\.[a-z-]+)*$/.test(kind)) {
      return c.json({ error: 'kind must look like event or event.battle' }, 400);
    }
    const records = store.window({
      from,
      to,
      ...(box ? { bbox: box as [number, number, number, number] } : {}),
      ...(kind ? { kind } : {}),
      minSalience: clamp(c.req.query('salience'), 1, 5, 1),
      limit: clamp(c.req.query('limit'), 1, 5000, 2000),
    });
    return c.json({ records }, 200, {
      'Cache-Control': 'public, max-age=300',
      ETag: `"${revision}"`,
    });
  });

  app.get('/v1/records/:id', (c) => {
    const detail = store.record(c.req.param('id'));
    return detail ? c.json(detail, 200, { 'Cache-Control': 'public, max-age=300' }) : c.notFound();
  });

  app.get('/v1/datasets', (c) =>
    c.json({ datasets: listDatasets(store) }, 200, { 'Cache-Control': DAY }),
  );

  app.get('/v1/datasets/:name', (c) => {
    const [, id = '', form = ''] =
      /^([a-z0-9-]+)\.(json|geojson|csv)$/.exec(c.req.param('name')) ?? [];
    const file = datasetAs(store, id, form);
    if (!file) return c.notFound();
    return c.body(file.text, 200, {
      'Content-Type': file.mime,
      'Content-Disposition': `inline; filename="yesterglobe-${id}.${form}"`,
      'Cache-Control': DAY,
    });
  });

  /** The world of one day as GeoJSON. */
  app.get('/v1/borders', (c) => {
    const asked = c.req.query('at');
    const span = asked === undefined ? null : readSpan(asked);
    if (!span) return c.json({ error: 'at must be a date such as 1648, 1939-09-01 or -0043' }, 400);
    // A whole year stands for its middle. Its first day still has the borders of the year before.
    const shapes = bordersAt(store, (span[0] + span[1]) / 2);
    return shapes
      ? c.body(shapes, 200, { 'Content-Type': 'application/geo+json', 'Cache-Control': DAY })
      : c.json({ error: 'unavailable' }, 503);
  });

  /** The opening paragraph and picture of the linked Wikipedia article. */
  app.get('/v1/records/:id/article', async (c) => {
    const lang = c.req.query('lang') === 'en' ? 'en' : 'de';
    const wikipedia = store.record(c.req.param('id'))?.record.links?.wikipedia;
    const title = wikipedia?.[lang];
    if (!title) return c.notFound();
    const article = await upstream.article(lang, title);
    return article
      ? c.json(article, 200, { 'Cache-Control': DAY })
      : c.json({ error: 'unavailable' }, 502);
  });

  app.get('/v1/records/:id/picture', async (c) => {
    const lang = c.req.query('lang') === 'en' ? 'en' : 'de';
    const title = store.record(c.req.param('id'))?.record.links?.wikipedia?.[lang];
    const picture = title ? (await upstream.article(lang, title))?.picture : null;
    const file = picture && (await upstream.picture(picture.file, 960));
    return file
      ? sendFile(c, file, imageType(picture.file), { 'Cache-Control': DAY })
      : c.notFound();
  });

  app.get('/v1/search', (c) => {
    const records = store.search(c.req.query('q') ?? '', clamp(c.req.query('limit'), 1, 50, 12));
    return c.json({ records });
  });

  app.get('/v1/assets/:name', async (c) => {
    const asset = store.asset(c.req.param('name'));
    if (!asset) return c.notFound();
    const brotli = asset.packed && (c.req.header('Accept-Encoding')?.includes('br') ?? false);
    return sendFile(c, brotli ? `${asset.file}.br` : asset.file, asset.mime, {
      'Cache-Control': FOREVER,
      Vary: 'Accept-Encoding',
      ...(brotli ? { 'Content-Encoding': 'br' } : {}),
    });
  });

  app.get('/v1/relief/:z{[0-9]+}/:x{[0-9]+}/:y{[0-9]+}', async (c) => {
    const [z, x, y] = [
      Number(c.req.param('z')),
      Number(c.req.param('x')),
      Number(c.req.param('y')),
    ];
    if (z > 12 || x >= 2 ** z || y >= 2 ** z) return c.notFound();
    const file = await upstream.relief(z, x, y);
    return file
      ? sendFile(c, file, 'image/png', { 'Cache-Control': FOREVER })
      : c.json({ error: 'unavailable' }, 502);
  });

  app.get('/v1/media/:file', async (c) => {
    const name = c.req.param('file');
    if (!store.usesMedia(name)) return c.notFound();
    const file = await upstream.picture(name, clamp(c.req.query('w'), 320, 1280, 960));
    return file
      ? sendFile(c, file, imageType(name), { 'Cache-Control': DAY })
      : c.json({ error: 'unavailable' }, 502);
  });

  return app;
}

/** "1939", "1939-09" or "1939-09-01/1939-10-06", as the first and the last moment. */
function readSpan(text: string): [from: Instant, to: Instant] | null {
  const [first = '', last] = text.split('/');
  try {
    const { start, end } = parseSpan({ start: first, end: last ?? first });
    return end ? [start.earliest, end.latest] : null;
  } catch {
    return null;
  }
}

/** Commons renders PNG, GIF and WebP as they are and everything else as JPEG. */
function imageType(name: string): string {
  const ending = /\.(png|gif|webp|svg)$/i.exec(name)?.[1]?.toLowerCase();
  return ending === 'svg' ? 'image/png' : `image/${ending ?? 'jpeg'}`;
}

export async function sendFile(
  c: Context,
  file: string,
  mime: string,
  headers: Record<string, string>,
) {
  const stamp = await stat(file);
  if (!memory.takes(stamp.size)) {
    const body = Readable.toWeb(createReadStream(file)) as ReadableStream;
    return c.body(body, 200, {
      'Content-Type': mime,
      'Content-Length': String(stamp.size),
      ...headers,
    });
  }
  const text = /^text\/|\+xml$/.test(mime);
  const packed = text && (c.req.header('Accept-Encoding')?.includes('br') ?? false);
  const body = await memory.read(file, stamp, packed);
  return c.body(body, 200, {
    'Content-Type': mime,
    'Content-Length': String(body.length),
    ...(text ? { Vary: 'Accept-Encoding' } : {}),
    ...(packed ? { 'Content-Encoding': 'br' } : {}),
    ...headers,
  });
}

function clamp(text: string | undefined, low: number, high: number, fallback: number): number {
  const n = Number(text ?? fallback);
  return Number.isFinite(n) ? Math.max(low, Math.min(high, Math.round(n))) : fallback;
}
