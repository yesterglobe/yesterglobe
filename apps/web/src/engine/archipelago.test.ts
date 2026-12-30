import { describe, expect, it } from 'vitest';
import { archipelagos, type Isle } from './archipelago.ts';

const isle = (lon: number, lat: number, area = 30): Isle => [
  (lon + 180) / 360,
  0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI),
  area,
];

describe('a state of islands', () => {
  it('is as wide as the way between its islands', () => {
    const [tonga, ...more] = archipelagos([
      isle(-175.2, -21.1, 258),
      isle(-174, -18.6, 120),
      isle(-173.8, -15.9),
    ]);
    expect(more).toEqual([]);
    expect(tonga?.width).toBeGreaterThan(300);
    expect(tonga?.alone).toBe(false);
  });

  it('can be several groups', () => {
    const kiribati = [
      isle(173, 1.4),
      isle(174.7, -1.3),
      isle(-171.7, -2.8),
      isle(-157.4, 1.9),
      isle(-159.3, 3.9),
    ];
    expect(archipelagos(kiribati)).toHaveLength(3);
  });

  it('may lie on both sides of the 180th meridian', () => {
    const [fiji, ...more] = archipelagos([isle(178, -17.8, 10_900), isle(-178.8, -18.2)]);
    expect(more).toEqual([]);
    const lon = (fiji?.at[0] ?? 0) * 360 - 180;
    expect(lon).toBeGreaterThan(179);
    expect(lon).toBeLessThan(180);
  });

  it('has room for its name even if it is one small island', () => {
    const [nauru] = archipelagos([isle(166.9, -0.5, 21)]);
    expect(nauru?.width).toBeGreaterThan(100);
    expect(nauru?.alone).toBe(true);
  });

  it('has its name under the coast when the islands lie close together', () => {
    const [savaii, upolu] = [isle(-172.45, -13.63, 1700), isle(-171.75, -13.92, 1125)];
    const [samoa] = archipelagos([savaii, upolu]);
    expect(samoa?.alone).toBe(true);
    const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (samoa?.at[1] ?? 0)))) * (180 / Math.PI);
    expect(lat).toBeLessThan(-14);
    expect(lat).toBeGreaterThan(-14.3);
  });
});
