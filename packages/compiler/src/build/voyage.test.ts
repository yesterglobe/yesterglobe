import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { inside } from './voyage.ts';

it('does not follow a link out of the folder of a dataset', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'atlas-'));
  try {
    await mkdir(path.join(root, 'set'));
    await writeFile(path.join(root, 'secret.webp'), 'secret');
    await writeFile(path.join(root, 'set', 'moon.webp'), 'moon');
    await symlink('../secret.webp', path.join(root, 'set', 'link.webp'));
    expect(await inside(path.join(root, 'set'), 'moon.webp')).toMatch(/moon\.webp$/);
    await expect(inside(path.join(root, 'set'), 'link.webp')).rejects.toThrow('leads out');
  } finally {
    await rm(root, { recursive: true });
  }
});
