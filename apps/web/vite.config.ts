import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const api = process.env.ATLAS_API ?? 'http://127.0.0.1:4180';

/** Everything but the app itself comes from the server: data, and the pages of apps/site. */
const proxy = Object.fromEntries(
  ['/v1', '/legal', '/site/', '^/(de|en)(/.*)?$', '^/$', '^/[a-z-]+\\.(txt|xml|json)$'].map(
    (path) => [path, api],
  ),
);

export default defineConfig({
  plugins: [react()],
  server: { port: 5180, proxy },
  preview: { port: 5181, proxy },
  build: {
    target: 'es2023',
    chunkSizeWarningLimit: 1400,
    // The site looks up in here how the script for its globe is called.
    manifest: true,
    rollupOptions: { input: { index: 'index.html', globe: 'src/globe.ts' } },
  },
  worker: { format: 'es' },
});
