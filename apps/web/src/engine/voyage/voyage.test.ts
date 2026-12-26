import type { Leg, VoyageFile } from '@atlas/format';
import { describe, expect, it } from 'vitest';
import { type Pose as AnyPose, between, cameraOf, hidden, project, type Room } from '../camera.ts';
import { len, sub, unit, type Vec } from '../vector.ts';
import { Director, type Manner, QUICK } from './director.ts';
import { type Home, Space } from './space.ts';
import { missionTime, secondsOf } from './time.ts';

type Pose = AnyPose<Home>;

const MOON: Vec = [380_000, 0, 0];
const name = { de: 'Schiff', en: 'Ship' };
const still = [0, 0, 0];

/** A made-up voyage of three hours: up, over to the Moon, down, and a while on the ground. */
const main: Leg = {
  frame: 'sky',
  t: [0, 600, 7200],
  p: [6378, 0, 0, 6578, 900, 0, 378_240, -200, 0],
  v: [0, 0.1, 0, 0.5, 2, 0, 50, 0, 0],
};
const lander: Leg = {
  frame: 'moon',
  t: [7200, 7800, 10_800, 10_860, 11_235],
  p: [-1760, -200, 0, -1737, 0, 0, -1737, 0, 0, -1739, 0, 0, -1750, -300, 0],
  v: [0, 1.5, 0, ...still, ...still, -0.05, -0.05, 0, 0, -1.6, 0],
};
const phase = (t: string, what: string, follow: string) => ({ t, what, follow, name });
const file = {
  record: 'milestone:made-up',
  start: 0,
  end: 0.125,
  zero: 0,
  voyage: {
    phases: [
      phase('0:00:00', 'launch', 'main'),
      phase('0:10:00', 'coast', 'main'),
      phase('2:00:01', 'descent', 'lander'),
      phase('2:10:00', 'ground', 'lander'),
      phase('3:00:00', 'ascent', 'lander'),
    ],
    walks: [],
    things: [],
    log: [],
  },
  crafts: [
    { id: 'main', name, crew: name, forms: [], legs: [main] },
    {
      id: 'lander',
      name,
      crew: name,
      forms: [],
      legs: [{ frame: 'sky', t: [0, 7200], p: [], v: [], beside: 'main' }, lander],
    },
  ],
  radius: 1737,
  site: { p: [-1737, 0, 0], east: [0, -1, 0], north: [0, 0, 1] },
  sky: {
    from: 0,
    step: 10_800,
    moon: [
      [...MOON, ...still],
      [...MOON, ...still],
    ],
    sun: [
      [-1, 1, 0],
      [-1, 1, 0],
    ],
    axes: [
      [1, 0, 0, 0, 1, 0, 0, 0, 1],
      [1, 0, 0, 0, 1, 0, 0, 0, 1],
    ],
  },
  earth: { axes: [1, 0, 0, 0, 1, 0, 0, 0, 1], spin: 7.292e-5 },
  pictures: { earth: '', moon: '', relief: '', site: [] },
} as unknown as VoyageFile;

const space = new Space(file);
const director = new Director(space);

describe('the time on board', () => {
  it('counts hours beyond a day', () => {
    expect(secondsOf('102:45:39.9')).toBeCloseTo(369_939.9);
    expect(missionTime(369_939.9)).toBe('102:45:39');
    expect(missionTime(-3)).toBe('00:00:00');
  });
});

describe('a ship', () => {
  it('goes through the points it is given, as fast as they say', () => {
    const spot = space.craft('main', 600);
    expect(spot?.p).toEqual([6578, 900, 0]);
    expect(spot?.v[1]).toBeCloseTo(2);
  });
  it('is as fast as the way it covers', () => {
    const [a, b] = [space.craft('main', 300), space.craft('main', 300.01)];
    const covered = len(sub(b?.p as Vec, a?.p as Vec)) / 0.01;
    expect(covered).toBeCloseTo(len(a?.v as Vec), 3);
  });
  it('goes where the ship goes that it is joined to', () => {
    expect(space.craft('lander', 3000)?.p).toEqual(space.craft('main', 3000)?.p);
    expect(space.craft('lander', 3000)?.beside).toBe('main');
  });
  it('is nowhere after it has been given up', () => {
    expect(space.craft('main', 7201)).toBeNull();
  });
  it('is measured from both bodies', () => {
    const far = space.distances('lander', 9000);
    expect(far?.height).toBeCloseTo(0);
    expect(far?.earth).toBeCloseTo(380_000 - 1737 - 6378, -1);
  });
});

describe('the camera', () => {
  const rooms: [string, Room, [number, number]][] = [
    ['a wide screen', { aspect: 2.4, wide: 1, high: 0.7 }, [0, 0.1]],
    ['a phone', { aspect: 0.5, wide: 1, high: 0.5 }, [0, 0.2]],
    ['a story beside it', { aspect: 1.6, wide: 0.66, high: 0.8 }, [0.34, 0]],
  ];
  it.each(rooms)('keeps the ship in the picture on %s', (_, room, shift) => {
    for (let t = 0; t <= space.length; t += 60)
      for (const pace of [1, QUICK * 10]) {
        const part = director.part(t);
        const { pose } = director.shot(t, pace, room);
        const spot = space.craft(part.follow, t);
        const camera = cameraOf(pose, room.aspect, shift);
        const p = space.move(spot?.p as Vec, spot?.home ?? 'sky', pose.home, t);
        const { x, y, ahead } = project(camera, p);
        expect(ahead, `${part.what} at ${t}`).toBeGreaterThan(0);
        expect(Math.max(Math.abs(x), Math.abs(y)), `${part.what} at ${t}`).toBeLessThan(1);
      }
  });
  it.each(rooms)('does not lose the ship between two shots on %s', (_, room, shift) => {
    for (const [i, part] of director.parts.entries()) {
      const before = director.parts[i - 1];
      if (!before) continue;
      const [from, to] = [before, part].map((p) => ({ part: p, pace: p.pace })) as [Manner, Manner];
      for (let s = 0.2; s <= 1; s += 0.05) {
        const t = part.start + s * 2.4 * part.pace;
        const { pose } = director.turned(t, from, to, room, s);
        const spot = space.craft(part.follow, t);
        const p = space.move(spot?.p as Vec, spot?.home ?? 'sky', pose.home, t);
        const { x, y, ahead } = project(cameraOf(pose, room.aspect, shift), p);
        expect(ahead, part.what).toBeGreaterThan(0);
        expect(Math.max(Math.abs(x), Math.abs(y)), `${part.what} at ${s}`).toBeLessThan(1);
      }
    }
  });
  it('is never inside the Moon or the Earth', () => {
    const room = { aspect: 1.6, wide: 1, high: 0.8 };
    for (let t = 0; t <= space.length; t += 60) {
      const camera = cameraOf(director.shot(t, 1, room).pose, 1.6, [0, 0]);
      expect(len(space.move(camera.eye, camera.home, 'sky', t))).toBeGreaterThan(6378);
      expect(len(space.move(camera.eye, camera.home, 'moon', t))).toBeGreaterThan(1737);
    }
  });
  it('knows what is behind a ball', () => {
    const pose: Pose = { home: 'sky', target: [0, 0, 0], back: [1, 0, 0], up: [0, 0, 1], far: 10 };
    const camera = cameraOf(pose, 1, [0, 0]);
    expect(hidden(camera, [-5, 0, 0], [0, 0, 0], 1)).toBe(true);
    expect(hidden(camera, [-5, 4, 0], [0, 0, 0], 1)).toBe(false);
    expect(hidden(camera, [1, 0, 0], [0, 0, 0], 1)).toBe(false);
  });
  it('turns from one place to the other without a jump', () => {
    const a: Pose = { home: 'sky', target: [0, 0, 0], back: [1, 0, 0], up: [0, 0, 1], far: 1 };
    const b: Pose = { ...a, target: [50, 9, 0], back: unit([-1, 0.01, 0]), far: 900 };
    let last = between(a, b, 0);
    for (let s = 0.01; s <= 1; s += 0.01) {
      const next = between(a, b, s);
      expect(len(next.back)).toBeCloseTo(1);
      expect(len(sub(next.back, last.back))).toBeLessThan(0.05);
      expect(next.far).toBeGreaterThan(last.far);
      last = next;
    }
  });
});
