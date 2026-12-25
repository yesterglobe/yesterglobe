import { parseDate } from '@atlas/chronology';
import { describe, expect, it } from 'vitest';
import { darkness, sunAbove } from './sun.ts';

const at = (text: string) => parseDate(text).earliest;
const berlin = [13.4, 52.52] as const;

describe('the sun', () => {
  it('stands as high at noon as the season allows', () => {
    // 90° less the latitude, and 23.44° more or less at the solstices.
    expect(sunAbove(at('2000-06-21T11:08Z'), ...berlin)).toBeCloseTo(90 - 52.52 + 23.44, 0);
    expect(sunAbove(at('2000-12-21T11:05Z'), ...berlin)).toBeCloseTo(90 - 52.52 - 23.44, 0);
  });

  it('is straight above the equator at the equinox', () => {
    expect(sunAbove(at('2000-03-20T12:07Z'), 0, 0)).toBeGreaterThan(89);
  });

  it('rises in the east: noon comes earlier there', () => {
    const t = at('1989-11-09T07:00Z');
    expect(sunAbove(t, 30, 52)).toBeGreaterThan(sunAbove(t, 0, 52));
  });

  it('works long before our era', () => {
    const [noon, midnight] = [at('-0043-03-15T11:10Z'), at('-0043-03-15T23:10Z')];
    expect(sunAbove(noon, 12.5, 41.9)).toBeGreaterThan(40);
    expect(sunAbove(midnight, 12.5, 41.9)).toBeLessThan(-40);
  });

  it('had long set when the first gate opened in Berlin', () => {
    expect(darkness(at('1989-11-09T23:30+01:00'), ...berlin)).toBe(1);
    expect(darkness(at('1989-11-09T12:00+01:00'), ...berlin)).toBe(0);
  });
});
