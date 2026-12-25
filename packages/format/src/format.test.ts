import { describe, expect, it } from 'vitest';
import {
  decodePack,
  encodePack,
  fileIn,
  RecordSchema,
  VarintReader,
  VarintWriter,
} from './index.ts';

const minimal = {
  id: 'test:something',
  kind: 'event.battle',
  title: { de: 'Etwas', en: 'Something' },
  time: '1939-09-01',
};

describe('records', () => {
  it('accepts a minimal record and fills in defaults', () => {
    const record = RecordSchema.parse(minimal);
    expect(record.salience).toBe(3);
    expect(record.confidence).toBe('documented');
  });

  it('demands both languages', () => {
    expect(RecordSchema.safeParse({ ...minimal, title: { en: 'Only' } }).success).toBe(false);
  });

  it('names the known components when one is misspelt', () => {
    const result = RecordSchema.safeParse({ ...minimal, components: { palce: {} } });
    expect(result.error?.issues[0]?.message).toContain('place, track, advance');
  });

  it('lets experiments through under x-', () => {
    expect(
      RecordSchema.safeParse({ ...minimal, components: { 'x-crowd': { n: 1 } } }).success,
    ).toBe(true);
  });

  it('explains impossible dates', () => {
    const result = RecordSchema.safeParse({ ...minimal, time: '1939-02-30' });
    expect(result.error?.issues[0]?.message).toContain('day 30 does not exist');
  });
});

describe('files of a dataset', () => {
  it('never lie outside of its folder', () => {
    const picture = fileIn('webp');
    expect(picture.safeParse('pictures/moon-color.webp').success).toBe(true);
    for (const path of ['../secret.webp', '/etc/x.webp', 'a/../../b.webp', 'a\\b.webp', 'key.json'])
      expect(picture.safeParse(path).success, path).toBe(false);
  });
});

describe('packs', () => {
  it('round-trips typed blocks of any length', () => {
    const bytes = encodePack(
      { a: 'ü' },
      { x: Uint8Array.of(1, 2, 3), y: Float32Array.of(0.5, -2) },
    );
    const pack = decodePack<{ a: string }>(bytes.buffer as ArrayBuffer);
    expect(pack.meta.a).toBe('ü');
    expect([...pack.block<Uint8Array>('x')]).toEqual([1, 2, 3]);
    expect([...pack.block<Float32Array>('y')]).toEqual([0.5, -2]);
  });

  it('round-trips varints beyond 32 bits', () => {
    const values = [0, 1, -1, 127, 128, -300, 2 ** 31, -(2 ** 40)];
    const writer = new VarintWriter();
    for (const v of values) writer.signed(v);
    const reader = new VarintReader(writer.finish());
    expect(values.map(() => reader.signed())).toEqual(values);
  });
});
