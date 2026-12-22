/**
 * AtlasPack: a JSON header followed by aligned binary blocks. One tiny container
 * for everything that is too large for JSON (topology, fronts, weather), readable
 * in the browser without a parser dependency.
 *
 *   "APK1" | u32 header length | header JSON | padding | blocks…
 */
export type BlockArray =
  | Uint8Array
  | Int8Array
  | Uint16Array
  | Int16Array
  | Uint32Array
  | Int32Array
  | Float32Array
  | Float64Array;

const TYPES = {
  u8: Uint8Array,
  i8: Int8Array,
  u16: Uint16Array,
  i16: Int16Array,
  u32: Uint32Array,
  i32: Int32Array,
  f32: Float32Array,
  f64: Float64Array,
} as const;
type BlockType = keyof typeof TYPES;

interface Header {
  meta: unknown;
  blocks: Record<string, { type: BlockType; offset: number; length: number }>;
}

const MAGIC = 0x314b5041; // "APK1", little endian
const align = (n: number) => (n + 7) & ~7;

export function encodePack(meta: unknown, blocks: Record<string, BlockArray>): Uint8Array {
  const header: Header = { meta, blocks: {} };
  let offset = 0;
  for (const [name, array] of Object.entries(blocks)) {
    const type = (Object.keys(TYPES) as BlockType[]).find((t) => array instanceof TYPES[t]);
    if (!type) throw new TypeError(`Block "${name}" has an unsupported type`);
    header.blocks[name] = { type, offset, length: array.length };
    offset = align(offset + array.byteLength);
  }
  const json = new TextEncoder().encode(JSON.stringify(header));
  const start = align(8 + json.length);
  const out = new Uint8Array(start + offset);
  const view = new DataView(out.buffer);
  view.setUint32(0, MAGIC, true);
  view.setUint32(4, json.length, true);
  out.set(json, 8);
  for (const [name, array] of Object.entries(blocks)) {
    const entry = header.blocks[name];
    if (entry) {
      out.set(
        new Uint8Array(array.buffer, array.byteOffset, array.byteLength),
        start + entry.offset,
      );
    }
  }
  return out;
}

export interface Pack<M> {
  meta: M;
  block<T extends BlockArray>(name: string): T;
}

export function decodePack<M>(buffer: ArrayBuffer): Pack<M> {
  const view = new DataView(buffer);
  if (buffer.byteLength < 8 || view.getUint32(0, true) !== MAGIC)
    throw new Error('Not an AtlasPack');
  const length = view.getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 8, length))) as Header;
  const start = align(8 + length);
  return {
    meta: header.meta as M,
    block<T extends BlockArray>(name: string): T {
      const entry = header.blocks[name];
      if (!entry) throw new Error(`Pack has no block "${name}"`);
      return new TYPES[entry.type](buffer, start + entry.offset, entry.length) as unknown as T;
    },
  };
}

/** Variable-length integers: small deltas become single bytes, which compress well. */
export class VarintWriter {
  #bytes: number[] = [];
  unsigned(value: number): void {
    let v = value;
    while (v > 127) {
      this.#bytes.push((v % 128) | 128);
      v = Math.floor(v / 128);
    }
    this.#bytes.push(v);
  }
  signed(value: number): void {
    this.unsigned(value < 0 ? -2 * value - 1 : 2 * value);
  }
  finish(): Uint8Array {
    return Uint8Array.from(this.#bytes);
  }
}

export class VarintReader {
  #bytes: Uint8Array;
  #at = 0;
  constructor(bytes: Uint8Array) {
    this.#bytes = bytes;
  }
  unsigned(): number {
    let result = 0;
    let scale = 1;
    for (;;) {
      const byte = this.#bytes[this.#at++];
      if (byte === undefined) throw new RangeError('Read past the end of a varint block');
      result += (byte & 127) * scale;
      if (byte < 128) return result;
      scale *= 128;
    }
  }
  signed(): number {
    const v = this.unsigned();
    return v % 2 ? -(v + 1) / 2 : v / 2;
  }
}
