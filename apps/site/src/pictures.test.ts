import { existsSync } from 'node:fs';
import { glob } from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from 'vitest';

const ROOT = path.join(import.meta.dirname, '../../..');

test('every story has its scene and its pictures for sharing', async () => {
  const missing: string[] = [];
  let count = 0;
  for await (const file of glob('data/datasets/*/stories/*.json', { cwd: ROOT })) {
    count++;
    const { id } = (await import(path.join(ROOT, file), { with: { type: 'json' } })).default;
    const name = String(id).replace(':', '-');
    for (const picture of [`scene-${name}`, `share/story-${name}.de`, `share/story-${name}.en`])
      if (!existsSync(path.join(ROOT, `apps/site/public/${picture}.jpg`))) missing.push(picture);
  }
  expect(count).toBeGreaterThan(0);
  expect(missing).toEqual([]);
});
