import { mkdtempSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { brotliDecompressSync } from 'node:zlib';
import { afterAll, describe, expect, it } from 'vitest';
import { Memory } from './memory.ts';

const folder = mkdtempSync(path.join(tmpdir(), 'atlas-memory-'));
afterAll(() => rmSync(folder, { recursive: true }));

const write = (name: string, text: string) => {
  const file = path.join(folder, name);
  writeFileSync(file, text);
  return file;
};

describe('memory', () => {
  it('reads a file once, however many ask for it', async () => {
    const memory = new Memory(1000);
    const file = write('once', 'text');
    const all = [1, 2, 3].map(() => memory.read(file, statSync(file), false));
    expect(new Set(all).size).toBe(1);
    expect(String(await all[0])).toBe('text');
  });

  it('compresses, and keeps both ways apart', async () => {
    const memory = new Memory(1000);
    const file = write('both', 'text '.repeat(20));
    const [plain, packed] = await Promise.all(
      [false, true].map((small) => memory.read(file, statSync(file), small)),
    );
    expect(String(plain)).toBe('text '.repeat(20));
    expect(packed?.length).toBeLessThan(20);
    expect(String(brotliDecompressSync(packed ?? ''))).toBe('text '.repeat(20));
  });

  it('notices that a file has changed', async () => {
    const memory = new Memory(1000);
    const file = write('change', 'old');
    await memory.read(file, statSync(file), false);
    write('change', 'new');
    utimesSync(file, 5, 5);
    expect(String(await memory.read(file, statSync(file), false))).toBe('new');
  });

  it('forgets what nobody has asked for the longest', async () => {
    const memory = new Memory(10);
    const [a, b, c] = ['aaaa', 'bbbb', 'cccc'].map((text) => write(text, text)) as [
      string,
      string,
      string,
    ];
    const read = (file: string) => memory.read(file, statSync(file), false);
    const first = [read(a), read(b)];
    expect(read(a)).toBe(first[0]);
    read(c);
    expect(read(a)).toBe(first[0]);
    expect(read(b)).not.toBe(first[1]);
  });

  it('does not remember a failure', async () => {
    const memory = new Memory(1000);
    const file = path.join(folder, 'late');
    const stamp = { size: 4, mtimeMs: 1 };
    await expect(memory.read(file, stamp, false)).rejects.toThrow();
    write('late', 'here');
    expect(String(await memory.read(file, stamp, false))).toBe('here');
  });
});
