import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createSite, originOf } from '@atlas/site';
import { SqliteStore } from '@atlas/store';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { compress } from 'hono/compress';
import { secureHeaders } from 'hono/secure-headers';
import { createApp, sendFile } from './app.ts';
import { readOperator } from './legal.ts';
import { Upstream } from './upstream.ts';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const DATA = process.env.ATLAS_DATA ?? path.join(ROOT, 'build/atlas');
const WEB = process.env.ATLAS_WEB ?? path.join(ROOT, 'apps/web/dist');
const CACHE = process.env.ATLAS_CACHE ?? path.join(ROOT, '.cache/upstream');
const PORT = Number(process.env.PORT ?? 4180);
/** Terrain exists for every spot on earth. Whoever looks at all of it must not fill the disk. */
const CACHE_LIMIT = Number(process.env.ATLAS_CACHE_MB ?? 4000) * 1e6;

if (!existsSync(path.join(DATA, 'atlas.db'))) {
  console.error('No atlas has been built yet. Run: npm run data:build');
  process.exit(1);
}

const app = new Hono();
app.use(compress());
/** Everything comes from this server, and the browser is told to insist on that. */
app.use(
  secureHeaders({
    contentSecurityPolicy: {
      defaultSrc: ["'self'"],
      imgSrc: ["'self'", 'data:', 'blob:'],
      styleSrc: ["'self'", "'unsafe-inline'"],
      workerSrc: ["'self'", 'blob:'],
      objectSrc: ["'none'"],
      baseUri: ["'none'"],
      frameAncestors: ["'self'"],
    },
    referrerPolicy: 'strict-origin-when-cross-origin',
    // Everything here is public, and a picture may also be shown elsewhere, as in a preview.
    crossOriginResourcePolicy: 'cross-origin',
    // Only a server that knows it is behind TLS may promise TLS.
    strictTransportSecurity: false,
  }),
);
const store = new SqliteStore(DATA);
const operator = readOperator(process.env.ATLAS_OPERATOR);
const upstream = new Upstream(CACHE, CACHE_LIMIT);
const api = createApp(store, upstream, operator);

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
};

/** In production the same process serves the web app. Its files have an ending, the app has not. */
app.get('*', async (c, next) => {
  const file = path.normalize(path.join(WEB, decodeURIComponent(c.req.path)));
  const mime = MIME[path.extname(file)];
  if (
    !mime ||
    mime.startsWith('text/html') ||
    !file.startsWith(WEB + path.sep) ||
    !existsSync(file)
  )
    return next();
  const immutable = file.includes(`${path.sep}assets${path.sep}`);
  return sendFile(c, file, mime, {
    'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'public, max-age=86400',
  });
});
app.get('/atlas', async (c) => {
  const index = path.join(WEB, 'index.html');
  if (!existsSync(index)) return c.text('The web app has not been built. Run: npm run build', 503);
  const html = (await readFile(index, 'utf8')).replaceAll('https://yesterglobe.org', originOf(c));
  return c.html(html, 200, { 'Cache-Control': 'no-cache' });
});
app.all('/v1/*', (c) => api.fetch(c.req.raw));
for (const page of ['/legal', '/openapi.json']) app.get(page, (c) => api.fetch(c.req.raw));
/** Everything else is a page to read, or a page that says that there is none. */
const site = createSite(store, {
  root: ROOT,
  web: WEB,
  legal: operator !== null,
  pictures: (name, width) => upstream.picture(name, width),
});
app.all('*', (c) => site.fetch(c.req.raw));

serve({ fetch: app.fetch, port: PORT, hostname: process.env.HOST ?? '127.0.0.1' }, ({ port }) => {
  console.log(`Yesterglobe on http://localhost:${port}`);
});
