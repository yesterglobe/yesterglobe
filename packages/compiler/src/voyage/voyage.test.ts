import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { Sky, Voyage } from '@atlas/format';
import { describe, expect, it } from 'vitest';
import { DATASETS_DIR } from '../paths.ts';
import { chart, kilometres, seconds, smooth } from './path.ts';
import { Heavens } from './sky.ts';
import { dot, length, sub, unit, type Vector } from './vector.ts';

const folder = path.join(DATASETS_DIR, 'moon-landing');
const read = async (file: string) => JSON.parse(await readFile(path.join(folder, file), 'utf8'));
const voyage = Voyage.parse((await read('events/apollo-11.json')).components['x-voyage']);
const heavens = new Heavens(Sky.parse(await read(voyage.sky)));
const zero = Date.parse(voyage.zero) / 1000;
const columbia = chart(voyage, heavens, 'columbia');
const eagle = chart(voyage, heavens, 'eagle');

/** The place of a craft at a moment, from the leg it is on. */
function at(course: typeof columbia, time: string): { p: Vector; frame: string } {
  const t = seconds(time);
  const leg = course.legs.find((l) => t >= (l.t[0] ?? 0) && t <= (l.t.at(-1) ?? 0));
  if (!leg) throw new Error(`nothing at ${time}`);
  const i = leg.t.findLastIndex((x) => x <= t);
  return { p: leg.p.slice(i * 3, i * 3 + 3) as Vector, frame: leg.frame };
}

describe('the sky of July 1969', () => {
  it('has the Sun low in the east when Eagle lands', () => {
    const t = zero + seconds('102:45:40');
    const moon = heavens.moonFrame(t);
    const sun = unit(sub(heavens.sun(t), heavens.moon(t)));
    const [lon, lat] = voyage.site.at.map((x) => (x * Math.PI) / 180) as [number, number];
    const up = [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)];
    const here = moon.map((axis) => dot(axis, sun));
    const height = Math.asin(up.reduce((sum, x, i) => sum + x * (here[i] ?? 0), 0));
    expect((height * 180) / Math.PI).toBeCloseTo(10.8, 0);
  });

  it('turns the Earth once in a sidereal day', () => {
    const a = heavens.earthFrame(zero);
    const b = heavens.earthFrame(zero + 86_164.0905);
    expect(length(sub(a[0], b[0]))).toBeLessThan(1e-6);
  });
});

describe('the path of Apollo 11', () => {
  it('has no gaps', () => {
    for (const { legs } of [columbia, eagle])
      for (const [i, leg] of legs.entries()) {
        const before = legs[i - 1];
        if (before) expect(leg.t[0]).toBeCloseTo(before.t.at(-1) ?? 0, 1);
        if (!before || leg.beside || before.beside || leg.frame !== before.frame) continue;
        const gap = length(sub(leg.p.slice(0, 3) as Vector, before.p.slice(-3) as Vector));
        expect(gap, `${leg.t[0]} s`).toBeLessThan(0.01);
      }
  });

  it('comes so close to the tables by free fall alone', () => {
    // In the first hours the last stage still blew off gas, and the report has misprints.
    for (const { t, until, km } of [...columbia.misses, ...eagle.misses]) {
      const hours = (seconds(until) - seconds(t)) / 3600;
      expect(km, `${t} to ${until}`).toBeLessThan(80 + 120 * hours);
    }
  });

  it('meets the line where the Moon begins to pull harder at the distance NASA gives', () => {
    // SP-4029: 186,437 nautical miles from the Earth, 33,823 from the Moon.
    const t = seconds('61:39:55');
    const leg = columbia.legs.find((l) => t >= (l.t[0] ?? 0) && t <= (l.t.at(-1) ?? 0));
    const i = leg?.t.findIndex((x) => x > t) ?? 0;
    const [t0 = 0, t1 = 1] = leg?.t.slice(i - 1, i + 1) ?? [];
    const [a, b] = [leg?.p.slice(i * 3 - 3, i * 3), leg?.p.slice(i * 3, i * 3 + 3)] as [
      Vector,
      Vector,
    ];
    const s = (t - t0) / (t1 - t0);
    const p = a.map((x, k) => x + ((b[k] ?? 0) - x) * s) as Vector;
    expect(length(p) / 1.852).toBeGreaterThan(185_000);
    expect(length(p) / 1.852).toBeLessThan(191_500);
    const moon = length(sub(p, heavens.moon(zero + t))) / 1.852;
    expect(moon).toBeGreaterThan(32_000);
    expect(moon).toBeLessThan(36_000);
  });

  it('never flies through the ground of the Moon', () => {
    const radius = kilometres(voyage.site.radius);
    for (const { legs } of [columbia, eagle])
      for (const leg of legs.filter((l) => l.frame === 'moon'))
        for (let i = 0; i < leg.p.length; i += 3)
          expect(length(leg.p.slice(i, i + 3) as Vector)).toBeGreaterThan(radius - 0.001);
  });

  it('is 75 feet above the ground when Aldrin says so', () => {
    const { p, frame } = at(eagle, '102:44:54');
    expect(frame).toBe('moon');
    const height = (length(p) - kilometres(voyage.site.radius)) / 0.000_304_8;
    expect(height).toBeGreaterThan(70);
    expect(height).toBeLessThan(80);
  });

  it('is still high up in the air when it has lost its speed', () => {
    const over = (time: string) => length(at(columbia, time).p) - 6377.2;
    for (let t = seconds('195:03:06'); t < seconds('195:12:06'); t += 5) {
      const { legs } = columbia;
      const leg = legs.find((l) => t >= (l.t[0] ?? 0) && t <= (l.t.at(-1) ?? 0));
      const i = leg?.t.findLastIndex((x) => x <= t) ?? 0;
      expect(length((leg?.p ?? []).slice(i * 3, i * 3 + 3) as Vector)).toBeGreaterThan(6377 + 6);
    }
    // The lowest point of the first dip and the top after it, in the reconstruction by NASA.
    expect(over('195:04:33')).toBeCloseTo(56, -1);
    expect(over('195:07:35')).toBeCloseTo(67.5, -1);
    // From the radio: 1,500 feet.
    expect(over('195:17:24')).toBeCloseTo(0.5, 0);
  });

  it('refuses a flight below the ground', () => {
    const path = voyage.crafts.map((craft) => ({
      ...craft,
      path: craft.path.filter(({ t }) => t === '195:03:05.7' || !/^195:(0|1[01])/.test(t)),
    }));
    expect(() => chart({ ...voyage, crafts: path }, heavens, 'columbia')).toThrow(
      'below the ground',
    );
  });

  it('ends in the Pacific', () => {
    const { p } = at(columbia, '195:18:35');
    const here = heavens.earthFrame(zero + seconds('195:18:35')).map((axis) => dot(axis, unit(p)));
    const lon = (Math.atan2(here[1] ?? 0, here[0] ?? 0) * 180) / Math.PI;
    const lat = (Math.asin(here[2] ?? 0) * 180) / Math.PI;
    expect(lon).toBeCloseTo(-169.15, 1);
    expect(lat).toBeCloseTo(13.2, 0);
  });
});

describe('quantities', () => {
  it('reads the units of the sources', () => {
    expect(kilometres('60 nmi')).toBeCloseTo(111.12);
    expect(kilometres('5000 ft/s')).toBeCloseTo(1.524);
    expect(() => kilometres('3 miles')).toThrow('not a unit');
  });
  it('draws a curve that never swings below its lowest point', () => {
    const curve = smooth([0, 10, 11, 30], [100, 1, 0, 0]);
    for (let t = 0; t <= 30; t += 0.5) expect(curve(t)).toBeGreaterThanOrEqual(0);
  });
});
