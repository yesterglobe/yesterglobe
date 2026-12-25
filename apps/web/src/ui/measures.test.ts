import { describe, expect, it } from 'vitest';
import { distance, pace } from './measures.ts';

describe('distances', () => {
  it('counts metres close to the ground and rounds far away', () => {
    expect(distance(0.0304, 'en')).toBe('30 m');
    expect(distance(15.24, 'de')).toBe('15,2 km');
    expect(distance(191.1, 'en')).toBe('191 km');
    expect(distance(345_678, 'de')).toBe('345.700 km');
  });
});

describe('pace', () => {
  it('speaks of kilometres per hour', () => {
    expect(pace(10.84, 'en')).toBe('39,020 km/h');
    expect(pace(0.0015, 'de')).toBe('5 km/h');
  });
});
