import { describe, expect, it } from 'vitest';
import { Memory } from './memory.ts';

describe('memory for finished pages', () => {
  it('forgets what was not used for longest when it is full', () => {
    const memory = new Memory<string>(10);
    memory.set('a', 'first', 5);
    memory.set('b', 'second', 5);
    expect(memory.get('a')).toBe('first');
    memory.set('c', 'third', 4);
    expect(memory.get('b')).toBeUndefined();
    expect(memory.get('a')).toBe('first');
    expect(memory.size).toBe(9);
  });

  it('never grows beyond its limit, whatever is asked for', () => {
    const memory = new Memory<number>(100);
    for (let i = 0; i < 1000; i++) {
      memory.set(`year-${i % 300}`, i, 1 + (i % 40));
      expect(memory.size).toBeLessThanOrEqual(100);
    }
    memory.set('huge', 1, 101);
    expect(memory.get('huge')).toBeUndefined();
  });
});
