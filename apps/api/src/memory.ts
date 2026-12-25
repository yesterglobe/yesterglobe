import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { brotliCompress, constants } from 'node:zlib';

const compress = promisify(brotliCompress);
/** A little larger than the best level makes it, but the first visitor does not wait for seconds. */
const LEVEL = { params: { [constants.BROTLI_PARAM_QUALITY]: 9 } };

export interface Stamp {
  size: number;
  mtimeMs: number;
}

/**
 * Keeps the files that everybody asks for. When many visitors come at once, a small server is busy
 * with their connections and has no time to read and compress the same program again for each.
 */
export class Memory {
  /** The order of the map is the order of use, oldest first. */
  #kept = new Map<string, Stamp & { body: Promise<Buffer<ArrayBuffer>> }>();
  #bytes = 0;
  #limit: number;

  constructor(limit: number) {
    this.#limit = limit;
  }

  /** A larger file would push out too many others. */
  takes(size: number): boolean {
    return size <= this.#limit / 16;
  }

  read(file: string, { size, mtimeMs }: Stamp, packed: boolean): Promise<Buffer<ArrayBuffer>> {
    // No path has this sign in it. With an ending it could be the name of another file.
    const key = packed ? `${file}\0` : file;
    const known = this.#kept.get(key);
    if (known) this.#drop(key, known.size);
    // Whoever comes while the file is still being read waits for the same reading.
    const body =
      known?.size === size && known.mtimeMs === mtimeMs
        ? known.body
        : readFile(file).then((plain) => (packed ? compress(plain, LEVEL) : plain));
    this.#kept.set(key, { size, mtimeMs, body });
    this.#bytes += size;
    for (const [oldest, { size }] of this.#kept) {
      if (this.#bytes <= this.#limit) break;
      this.#drop(oldest, size);
    }
    body.catch(() => this.#kept.get(key)?.body === body && this.#drop(key, size));
    return body;
  }

  #drop(key: string, size: number): void {
    if (this.#kept.delete(key)) this.#bytes -= size;
  }
}
