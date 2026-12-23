import { describe, expect, it } from 'vitest';
import { largest, settle } from './fronts.ts';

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

describe('the days of a campaign', () => {
  const theatre = (name: string, start: number, size: number) => ({
    ...{ name, start, end: 200 },
    fronts: [{ bounds: [0, 0, size, size] as [number, number, number, number] }],
  });
  const theatres = [theatre('karelia', 18, 1), theatre('east', 0, 3)];

  it('are counted for the largest of several fronts', () => {
    expect(largest(theatres, 30)?.name).toBe('east');
  });

  it('end with the campaign', () => {
    expect(largest(theatres, 201)).toBeUndefined();
  });
});
