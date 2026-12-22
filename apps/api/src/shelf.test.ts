import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { Shelf } from './shelf.ts';

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(path.join(tmpdir(), 'atlas-shelf-'));
});
afterEach(() => rmSync(folder, { recursive: true }));

/** A file of ten bytes that was written `age` seconds ago. */
function file(name: string, age = 0): string {
  const at = path.join(folder, name);
  mkdirSync(path.dirname(at), { recursive: true });
  writeFileSync(at, '0123456789');
  const then = Date.now() / 1000 - age;
  utimesSync(at, then, then);
  return at;
}

it('removes what has not been used for the longest time', () => {
  const [a, b, c] = [file('a'), file('b'), file('c')];
  const shelf = new Shelf(path.join(folder, 'nothing-here-yet'), 20);
  shelf.put(a, 10);
  shelf.put(b, 10);
  shelf.touch(a);
  shelf.put(c, 10);
  expect([a, b, c].map((f) => existsSync(f))).toEqual([true, false, true]);
});

it('counts what an earlier run has left, in every folder', () => {
  const [old, recent] = [file('relief/3/1-2.png', 500), file('pictures/x.img', 5)];
  new Shelf(folder, 15);
  expect(existsSync(old)).toBe(false);
  expect(existsSync(recent)).toBe(true);
});

it('counts a file only once and never removes the one it was just given', () => {
  const [a, b] = [file('a'), file('b')];
  const shelf = new Shelf(path.join(folder, 'nothing-here-yet'), 25);
  shelf.put(a, 10);
  shelf.put(b, 10);
  shelf.put(b, 10);
  expect(existsSync(a)).toBe(true);
  shelf.put(b, 99);
  expect([a, b].map((f) => existsSync(f))).toEqual([false, true]);
});
