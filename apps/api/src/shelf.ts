import { type Dirent, readdirSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';

/** Keeps a folder below a size by removing the files that nobody has asked for the longest. */
export class Shelf {
  /** Size by file. The order of the map is the order of use, oldest first. */
  #files = new Map<string, number>();
  #bytes = 0;
  #limit: number;

  constructor(folder: string, limit: number) {
    this.#limit = limit;
    const found = list(folder).map((file) => ({ file, stat: statSync(file) }));
    found.sort((a, b) => a.stat.mtimeMs - b.stat.mtimeMs);
    for (const { file, stat } of found) this.put(file, stat.size);
  }

  touch(file: string): void {
    const size = this.#files.get(file);
    if (size === undefined) return;
    this.#files.delete(file);
    this.#files.set(file, size);
  }

  put(file: string, size: number): void {
    this.#bytes += size - (this.#files.get(file) ?? 0);
    this.#files.delete(file);
    this.#files.set(file, size);
    for (const [oldest, bytes] of this.#files) {
      // The newest file stays even if it is larger than the whole shelf: someone waits for it.
      if (this.#bytes <= this.#limit || oldest === file) break;
      rmSync(oldest, { force: true });
      this.#files.delete(oldest);
      this.#bytes -= bytes;
    }
  }
}

function list(folder: string): string[] {
  let entries: Dirent[];
  try {
    entries = readdirSync(folder, { recursive: true, withFileTypes: true });
  } catch {
    return [];
  }
  return entries.filter((e) => e.isFile()).map((e) => path.join(e.parentPath, e.name));
}
