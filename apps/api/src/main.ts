import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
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
    // Only a server that knows it is behind TLS may promise TLS.
    strictTransportSecurity: false,
  }),
);
app.route(
  '/',
  createApp(
    new SqliteStore(DATA),
    new Upstream(CACHE, CACHE_LIMIT),
    readOperator(process.env.ATLAS_OPERATOR),
  ),
);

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

/** In production the same process serves the web app; every unknown path is the app itself. */
app.get('*', async (c) => {
  const file = path.normalize(path.join(WEB, decodeURIComponent(c.req.path)));
  const mime = MIME[path.extname(file)];
  if (mime && file.startsWith(WEB + path.sep) && existsSync(file)) {
    const immutable = file.includes(`${path.sep}assets${path.sep}`);
    return sendFile(c, file, mime, {
      'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
  }
  const index = path.join(WEB, 'index.html');
  if (c.req.path.startsWith('/v1/') || !existsSync(index))
    return c.json({ error: 'not found' }, 404);
  return c.html(await readFile(index, 'utf8'), 200, { 'Cache-Control': 'no-cache' });
});

serve({ fetch: app.fetch, port: PORT, hostname: process.env.HOST ?? '127.0.0.1' }, ({ port }) => {
  console.log(`Yesterglobe on http://localhost:${port}`);
});
