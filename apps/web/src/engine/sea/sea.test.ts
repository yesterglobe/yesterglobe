import type { Lifeboat, SinkingFile } from '@atlas/format';
import { describe, expect, it } from 'vitest';
import { sunAbove } from '../sun.ts';
import { add, dot, inward, len, mul, sub, type Vec } from '../vector.ts';
import { Director } from './director.ts';
import { Fleet, LOWERING } from './fleet.ts';
import { heaven, starAt, towardsSun } from './heaven.ts';
import { DECK, FORECASTLE, half, LENGTH, sheer } from './lines.ts';
import { clockOf, count, entries } from './log.ts';
import { gliding, lying, Motion } from './motion.ts';

const name = { de: 'Name', en: 'Name' };
const HOUR = 3600;
/** Seconds since 23:30, for a clock on board. */
const at = (hour: number, minute: number, second = 0) =>
  ((hour + 24 - 23) % 24) * HOUR + (minute - 30) * 60 + second;

const boat = (id: string, side: Lifeboat['side'], lowered: number, more = {}): Lifeboat => ({
  id,
  kind: 'lifeboat',
  side,
  at: 70,
  seats: 65,
  lowered,
  washed: false,
  people: 28,
  reported: null,
  rescued: { t: null, people: 28 },
  text: { de: `Boot ${id}`, en: `Boat ${id}` },
  ...more,
});

/** The hull and the angles of the Titanic, with four of her boats. */
const file: SinkingFile = {
  record: 'event:made-up',
  start: 0,
  end: 0.375,
  // 14 April 1912, 23:30 on board.
  zero: -21_079.897_222,
  length: at(8, 30),
  clock: { minutes: -178, name },
  at: [-49.95, 41.73],
  ship: { name, form: 'olympic', length: LENGTH, breadth: 28.2, draught: 10.5, pivot: 173 },
  course: [
    { t: 0, heading: 266, speed: 11 },
    { t: at(23, 40), heading: 243, speed: 10 },
    { t: at(23, 47), heading: 262, speed: 0 },
    { t: at(1, 0), heading: 350, speed: 0 },
  ],
  iceberg: { t: at(23, 40), side: 'starboard', at: 8, high: 30 },
  attitude: [
    { t: at(23, 40), trim: 0, list: 0, sunk: 0 },
    { t: at(0, 0), trim: 1.2, list: 6.5, sunk: 0 },
    { t: at(1, 20), trim: 4, list: 0, sunk: 0 },
    { t: at(1, 45), trim: 5, list: -6, sunk: 0 },
    { t: at(2, 15), trim: 10, list: -9, sunk: 0 },
    { t: at(2, 18), trim: 15, list: -8, sunk: 0 },
  ],
  broken: {
    t: at(2, 18),
    at: 140,
    bow: [
      { t: at(2, 18), trim: 15, list: -8, sunk: 0 },
      { t: at(2, 20), trim: 50, list: 0, sunk: 190 },
    ],
    stern: [
      { t: at(2, 18), trim: 15, list: -8, sunk: 0 },
      { t: at(2, 19, 22), trim: 76, list: -6, sunk: 27 },
      { t: at(2, 20), trim: 84, list: 0, sunk: 104 },
    ],
  },
  funnels: [{ funnel: 1, falls: at(2, 16) }],
  lights: at(2, 17, 50),
  steam: null,
  rockets: [],
  people: { aboard: 200, saved: 100, died: 100 },
  cries: at(3, 0),
  boats: [
    boat('7', 'starboard', at(0, 40)),
    boat('8', 'port', at(1, 0), { people: 40, rescued: { t: at(4, 10), people: 46 } }),
    boat('15', 'starboard', at(1, 38), { at: 195, people: 20, rescued: { t: null, people: 17 } }),
    boat('b', 'port', at(2, 15), { washed: true, people: 9, rescued: null }),
  ],
  moves: [
    { t: at(2, 30), from: null, to: '8', people: 3 },
    { t: at(3, 0), from: '15', to: '8', people: 3 },
    { t: at(6, 0), from: 'b', to: '7', people: 9 },
  ],
  rescue: {
    name,
    form: 'carpathia',
    length: 170,
    breadth: 19.6,
    t: at(4, 5),
    from: 128,
    flare: null,
  },
  phases: [
    { t: 0, what: 'voyage', name },
    { t: at(23, 39, 20), what: 'collision', name },
    { t: at(23, 40, 45), what: 'waiting', name },
    { t: at(0, 38), what: 'boats', name },
    { t: at(1, 18), what: 'last-boats', name },
    { t: at(2, 10), what: 'end', name },
    { t: at(2, 20, 20), what: 'adrift', name },
    { t: at(3, 50), what: 'rescue', name },
  ],
  log: [
    { t: at(23, 40), text: { de: 'Der Eisberg', en: 'The iceberg' } },
    { t: at(2, 20), text: { de: 'Das Ende', en: 'The end' } },
  ],
};
const motion = new Motion(file);
const fleet = new Fleet(motion);
const height = (t: number, fromBow: number, port: number, above: number) =>
  motion.onBoard(motion.piece(t, fromBow), fromBow, port, above)[2];

describe('a curve between known moments', () => {
  it('goes through every one and never beyond them', () => {
    const rows = [0, 6, 5, 5, -9].map((x, i) => ({ t: i * 100, x }));
    const curve = gliding(rows, 'x');
    for (const { t, x } of rows) expect(curve(t)).toBeCloseTo(x, 9);
    for (let t = -50; t < 500; t += 3) {
      const i = Math.max(0, Math.min(3, Math.floor(t / 100)));
      const [a, b] = [rows[i]?.x ?? 0, rows[i + 1]?.x ?? 0];
      expect(curve(t)).toBeGreaterThanOrEqual(Math.min(a, b) - 1e-9);
      expect(curve(t)).toBeLessThanOrEqual(Math.max(a, b) + 1e-9);
    }
  });
});

describe('the ship', () => {
  it('leans over the way the angles say', () => {
    const [forward, port] = lying(90, 10, 5);
    expect(forward[0]).toBeGreaterThan(0.9);
    expect(forward[2]).toBeCloseTo(-Math.sin((10 * Math.PI) / 180), 6);
    // Starboard is down, so the port side is up.
    expect(port[2]).toBeGreaterThan(0.08);
    expect(dot(forward, port)).toBeCloseTo(0, 9);
  });

  it('sails until it stands still where the wreck was left', () => {
    expect(len(motion.place(at(1, 0)))).toBeCloseTo(0, 6);
    const [east, north] = motion.place(0);
    expect(east).toBeGreaterThan(5000);
    expect(Math.abs(north)).toBeLessThan(2500);
  });

  it('dips its decks into the sea when witnesses saw them go under', () => {
    const well = FORECASTLE + 8;
    const deck = DECK.c + sheer(well);
    expect(height(at(1, 20), well, 0, deck)).toBeGreaterThan(1);
    expect(height(at(2, 5), well, 0, deck)).toBeLessThan(0);
    // Around a quarter past two the water comes up to the bridge.
    expect(Math.abs(height(at(2, 15), 56, 0, DECK.boat))).toBeLessThan(5);
  });

  it('breaks in two without a jump, and the stern stands up', () => {
    const [whole] = motion.pieces(at(2, 17, 59));
    const [bow, stern] = motion.pieces(at(2, 18));
    for (const piece of [bow, stern])
      expect(len(sub(piece?.p ?? [99, 99, 99], whole?.p ?? [0, 0, 0]))).toBeLessThan(1);
    expect(height(at(2, 19, 22), LENGTH, 0, 0)).toBeGreaterThan(30);
    for (const at_ of [140, 200, LENGTH]) expect(height(at(2, 20), at_, 0, 0)).toBeLessThan(0);
  });
});

describe('the boats', () => {
  it('fill on deck, change people on the sea and are empty in the end', () => {
    const [seven, eight, fifteen] = file.boats as [Lifeboat, Lifeboat, Lifeboat, Lifeboat];
    expect(fleet.people(seven, at(0, 10))).toBe(0);
    expect(fleet.people(seven, at(0, 41))).toBe(28);
    expect(fleet.people(eight, at(2, 31))).toBe(43);
    expect(fleet.people(eight, at(3, 1))).toBe(46);
    expect(fleet.people(fifteen, at(3, 1))).toBe(17);
    expect(fleet.boats(at(4, 40)).some(({ boat: { id } }) => id === '8')).toBe(false);
  });

  it('never pass through the side of the ship', () => {
    for (let t = at(0, 0); t < at(2, 20); t += 15)
      for (const { boat, p, state } of fleet.boats(t)) {
        if (state === 'deck' || boat.washed) continue;
        for (const piece of motion.pieces(t)) {
          const [ahead, port, above] = inward(piece.axes, sub(p, piece.p));
          if (-ahead < piece.from || -ahead > piece.to) continue;
          const wide = half(-ahead, Math.min(DECK.a, above));
          expect(Math.abs(port), `boat ${boat.id} at ${clockOf(file, t)}`).toBeGreaterThan(wide);
        }
      }
  });

  it('go down on the side where they hung', () => {
    const down = fleet.boats(at(1, 0) + LOWERING / 2).find(({ boat }) => boat.id === '8');
    expect(down?.state).toBe('ropes');
    const piece = motion.piece(at(1, 0) + LOWERING / 2, 70);
    expect(inward(piece.axes, sub(down?.p ?? [0, 0, 0], piece.p))[1]).toBeGreaterThan(0);
  });

  it('are counted in the minute in which they leave', () => {
    expect(count(file, at(0, 39))).toEqual({ aboard: 200, away: 0, empty: 0 });
    expect(count(file, at(1, 0))).toEqual({ aboard: 132, away: 68, empty: 62 });
    // Who reached the overturned boat is counted when the ship is gone, like those pulled in.
    expect(count(file, at(2, 16)).away).toBe(88);
    expect(count(file, at(2, 40))).toEqual({ aboard: 100, away: 100, empty: 107 });
  });
});

describe('the clock on board', () => {
  it('starts again at midnight', () => {
    expect(clockOf(file, 0)).toBe('23:30');
    expect(clockOf(file, at(0, 0))).toBe('0:00');
    expect(clockOf(file, at(2, 17, 50), true)).toBe('2:17:50');
  });

  it('puts every boat into the log', () => {
    expect(entries(file).map(({ t }) => clockOf(file, t))).toEqual([
      '23:40',
      '0:40',
      '1:00',
      '1:38',
      '2:15',
      '2:20',
    ]);
  });
});

describe('the sky', () => {
  it('turns around the pole star and has the Sun where the map has it', () => {
    const [lon, lat] = file.at;
    const way = (star: Vec, t: number) => {
      const axes = heaven(t, lon, lat);
      return [0, 1, 2].map((i) =>
        axes.reduce((sum, axis, k) => sum + (axis[i] ?? 0) * (star[k] ?? 0), 0),
      );
    };
    for (const hours of [0, 5, 13]) {
      const pole = way(starAt(0, 90), file.zero + hours / 24);
      expect(pole[1]).toBeCloseTo(Math.cos((lat * Math.PI) / 180), 6);
      expect(pole[2]).toBeCloseTo(Math.sin((lat * Math.PI) / 180), 6);
    }
    for (let h = 0; h < 24; h += 1.5) {
      const t = file.zero + h / 24;
      const above = (Math.asin(towardsSun(t, lon, lat)[2]) * 180) / Math.PI;
      expect(above).toBeCloseTo(sunAbove(t, lon, lat), 0);
    }
  });

  it('is dark when the ship sinks, and light when the last boats are found', () => {
    const [lon, lat] = file.at;
    expect(sunAbove(file.zero + at(2, 20) / 86_400, lon, lat)).toBeLessThan(-18);
    expect(sunAbove(file.zero + at(8, 15) / 86_400, lon, lat)).toBeGreaterThan(20);
  });
});

describe('the camera', () => {
  const director = new Director(motion, fleet);
  const room = { aspect: 1.6, wide: 1, high: 1 };

  it('stays above the water and goes along with the ship without a jump', () => {
    let before: Vec | null = null;
    for (const { what, start, end } of director.parts)
      for (let s = 0; s < 1; s += 0.004) {
        const t = start + (end - start) * s;
        const { target, back, far } = director.shot(t, room);
        const [e, n, up] = add(target, mul(back, far));
        expect(up, clockOf(file, t)).toBeGreaterThan(1);
        const [east, north] = motion.place(t);
        const eye: Vec = [e - east, n - north, up];
        if (before) expect(len(sub(eye, before)), `${what} ${clockOf(file, t)}`).toBeLessThan(40);
        before = eye;
      }
  });
});
