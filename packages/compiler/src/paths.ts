import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const DATA_DIR = path.join(ROOT, 'data');
export const DATASETS_DIR = path.join(DATA_DIR, 'datasets');
export const VOICE_DIR = path.join(DATA_DIR, 'voice');
export const CACHE_DIR = path.join(ROOT, '.cache');
export const BUILD_DIR = path.join(ROOT, 'build', 'atlas');
