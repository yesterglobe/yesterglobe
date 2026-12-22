import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const api = process.env.ATLAS_API ?? 'http://127.0.0.1:4180';

export default defineConfig({
  plugins: [react()],
  server: { port: 5180, proxy: { '/v1': api, '/legal': api } },
  preview: { port: 5181, proxy: { '/v1': api, '/legal': api } },
  build: { target: 'es2023', chunkSizeWarningLimit: 1400 },
  worker: { format: 'es' },
});
