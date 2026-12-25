import { describe, expect, it } from 'vitest';
import { joinLines } from './ground.ts';

describe('a street in pieces', () => {
  it('becomes one line, whichever way the pieces run', () => {
    const [street, ...more] = joinLines([
      [
        [1, 0],
        [2, 0],
      ],
      [
        [3, 0],
        [2, 0],
      ],
      [
        [1, 0],
        [0, 0],
      ],
    ]);
    expect(more).toEqual([]);
    expect(street?.map(([x]) => x).toSorted()).toEqual([0, 1, 2, 3]);
    expect([0, 3]).toContain(street?.[0]?.[0]);
  });

  it('stays in two where there is a gap', () => {
    const lines = joinLines([
      [
        [0, 0],
        [1, 0],
      ],
      [
        [2, 0],
        [3, 0],
      ],
    ]);
    expect(lines).toHaveLength(2);
  });
});
