import { describe, expect, it } from 'vitest';
import { campaignAt, settle } from './fronts.ts';

const attack = { actor: 'state:german-reich', regains: false, start: 0, rest: 100 };
const ally = { ...attack, actor: 'state:italy' };
const counterattack = { actor: 'state:soviet-union', regains: true, start: 5, rest: 100 };
const never = expect.closeTo(1e6);

describe('fronts in the same theatre', () => {
  it('win back only what an opponent had taken before', () => {
    expect(settle([4, 9], [attack, counterattack])).toEqual([4, 9]);
    expect(settle([20, 9], [attack, { ...counterattack, rest: 15 }])).toEqual([20, never]);
  });

  it('leave two attackers of the same country alone', () => {
    expect(settle([20, 9], [attack, ally])).toEqual([20, 9]);
  });

  it('win back land no matter which attacker took it', () => {
    expect(settle([20, 3, 25], [attack, ally, counterattack])).toEqual([20, 3, 25]);
  });

  it('leave no sliver of a standing front behind the line where the other side starts next', () => {
    // At its limit the times of the standing front rise from 0, so a hair of it lies beyond.
    const next = { ...counterattack, start: 0.3 };
    expect(settle([0.5, 0.3], [attack, next])).toEqual([never, never]);
    expect(settle([0.1, 0.3], [attack, next])).toEqual([0.1, 0.3]);
    expect(settle([0, 0.6], [attack, next])).toEqual([0, 0.6]);
  });

  it('do not take again what their own side already holds', () => {
    const again = [
      { ...attack, start: 20 },
      { ...counterattack, start: 50 },
    ];
    const fronts = [attack, counterattack, ...again];
    expect(settle([4, 60, 30, 70], fronts)).toEqual([4, never, never, 70]);
    expect(settle([4, 9, 30, 70], fronts)).toEqual([4, 9, 30, 70]);
  });

  it('take nothing where a later campaign of the opponent has been before', () => {
    const relief = { ...attack, start: 20 };
    expect(settle([9.3, 9.1], [attack, counterattack])).toEqual([never, never]);
    expect(settle([4, 40, 30], [attack, counterattack, relief])).toEqual([4, never, never]);
    expect(settle([4, 30, 40], [attack, counterattack, relief])).toEqual([4, 30, 40]);
  });

  it('take nothing after their campaign has ended', () => {
    expect(settle([120, 130], [attack, counterattack])).toEqual([never, never]);
    expect(settle([4, 120], [attack, counterattack])).toEqual([4, never]);
  });
});

describe('the days of a campaign', () => {
  const theatre = (name: string, start: number, bounds: [number, number, number, number]) => ({
    ...{ name, start, end: 200 },
    fronts: [{ bounds }],
  });
  const theatres = [
    theatre('karelia', 18, [0.58, 0.26, 0.6, 0.29]),
    theatre('east', 0, [0.54, 0.24, 0.64, 0.37]),
    theatre('west', 100, [0.48, 0.32, 0.53, 0.37]),
    theatre('new guinea', 100, [0.89, 0.5, 1.03, 0.54]),
  ];

  it('are counted where the visitor looks', () => {
    expect(campaignAt(theatres, 120, [0.5, 0.345])?.name).toBe('west');
    expect(campaignAt(theatres, 120, [0.58, 0.34])?.name).toBe('east');
    expect(campaignAt(theatres, 120, [0.28, 0.38])).toBeUndefined();
  });

  it('are counted for the largest of several fronts at the same place', () => {
    expect(campaignAt(theatres, 30, [0.59, 0.28])?.name).toBe('east');
  });

  it('are counted on both sides of the date line', () => {
    expect(campaignAt(theatres, 120, [0.01, 0.52])?.name).toBe('new guinea');
  });

  it('begin and end with the campaign', () => {
    expect(campaignAt(theatres, 99, [0.5, 0.345])).toBeUndefined();
    expect(campaignAt(theatres, 201, [0.5, 0.345])).toBeUndefined();
  });
});
