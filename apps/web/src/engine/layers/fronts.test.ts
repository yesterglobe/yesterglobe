import { describe, expect, it } from 'vitest';
import { settle } from './fronts.ts';

const attack = { regains: false };
const counterattack = { regains: true };

describe('fronts in the same theatre', () => {
  it('win back only what an opponent had taken before', () => {
    const fronts = [attack, counterattack];
    expect(settle([4, 9], fronts)).toEqual([4, 9]);
    expect(settle([20, 9], fronts)[1]).toBeGreaterThan(1e5);
  });

  it('leave two attackers of the same country alone', () => {
    expect(settle([20, 9], [attack, attack])).toEqual([20, 9]);
  });

  it('win back land no matter which attacker took it', () => {
    expect(settle([20, 3, 9], [attack, attack, counterattack])).toEqual([20, 3, 9]);
  });
});
