import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { LARGEST, previewOf } from './photo.ts';

const folder = mkdtempSync(path.join(tmpdir(), 'atlas-photo-'));
afterAll(() => rmSync(folder, { recursive: true }));
const file = (name: string, size: number) => {
  const full = path.join(folder, name);
  writeFileSync(full, new Uint8Array(size));
  return full;
};
const small = file('small', 1000);
const large = file('large', LARGEST + 1);

describe('photos in previews', () => {
  it('takes the wide version if messengers accept it', async () => {
    const pictures = vi.fn(async () => small);
    expect(await previewOf(pictures, 'A.jpg')).toBe(small);
    expect(pictures).toHaveBeenCalledExactlyOnceWith('A.jpg', 960);
  });

  it('takes a smaller version if the wide one is too heavy', async () => {
    expect(await previewOf(async (_, width) => (width === 960 ? large : small), 'A.jpg')).toBe(
      small,
    );
  });

  it('gives up if there is none, so that a picture of ours can step in', async () => {
    expect(await previewOf(async () => null, 'A.jpg')).toBeNull();
    expect(await previewOf(async () => large, 'A.jpg')).toBeNull();
  });
});
