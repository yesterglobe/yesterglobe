import type { Phase } from '@atlas/format';
import { between, type Pose, TAN } from './camera.ts';
import {
  add,
  beside,
  cross,
  dot,
  EARTH,
  type Home,
  len,
  mixed,
  mul,
  type Space,
  type Spot,
  sub,
  unit,
  type Vec,
} from './space.ts';
import { secondsOf } from './time.ts';
import type { Memory } from './trails.ts';

/** Seconds in which each part of the voyage is played. Two days of coasting may pass in a breath. */
const LENGTH: Record<Phase, number> = {
  launch: 44,
  orbit: 9,
  depart: 6,
  coast: 32,
  apart: 10,
  descent: 80,
  ground: 7,
  walk: 66,
  ascent: 28,
  meet: 14,
  entry: 30,
};
/** Seconds of the voyage per second of viewing, from which on single ships only rush by. */
export const QUICK = 150;

export interface Part {
  what: Phase;
  follow: string;
  start: number;
  end: number;
  /** Seconds of the voyage per second of viewing. */
  pace: number;
}

/** The room for the picture: its shape, and how much of it no text covers. */
export interface Room {
  aspect: number;
  wide: number;
  high: number;
}

export interface Shot {
  pose: Pose;
  memory: Memory;
}

/** What one looks at, and how fast it goes by. */
export interface Manner {
  part: Part;
  pace: number;
}

/** Decides from where to look at each moment. Only time and the room decide, never the frame before. */
export class Director {
  readonly parts: Part[];
  readonly #space: Space;

  constructor(space: Space) {
    this.#space = space;
    const { phases } = space.file.voyage;
    this.parts = phases.map(({ t, what, follow }, i) => {
      const start = secondsOf(t);
      const next = phases[i + 1];
      const end = next ? secondsOf(next.t) : space.length;
      return { what, follow, start, end, pace: (end - start) / LENGTH[what] };
    });
  }

  part(t: number): Part {
    return (this.parts.findLast(({ start }) => t >= start) ?? this.parts[0]) as Part;
  }

  shot(t: number, pace: number, room: Room, part = this.part(t)): Shot {
    const spot = this.#space.craft(part.follow, t);
    const s = Math.max(0, Math.min(1, (t - part.start) / (part.end - part.start)));
    if (!spot) return this.#globe('sky', t, room);
    const scene = { t, s, part, spot, room, local: local(spot, this.#space, t) };
    if (pace < QUICK) {
      if (part.what === 'coast' || part.what === 'orbit' || part.what === 'depart')
        return this.#companion(scene);
      if (part.what === 'apart' || part.what === 'meet') return this.#together(scene);
    }
    switch (part.what) {
      case 'launch':
        return this.#launch(scene);
      case 'orbit':
      case 'apart':
      case 'meet':
        return this.#globe(spot.home, t, room);
      case 'depart':
        return this.#globe(spot.home, t, room);
      case 'coast':
        return this.#coast(scene);
      case 'descent':
        return this.#descent(scene);
      case 'ground':
      case 'walk':
        return this.#site(scene);
      case 'ascent':
        return this.#ascent(scene);
      case 'entry':
        return this.#entry(scene);
    }
  }

  /** The shot on its way from the one before, `s` from 0 to 1. The ship may fly on meanwhile. */
  turned(t: number, from: Manner, to: Manner, room: Room, s: number): Shot {
    const old = this.shot(t, from.pace, room, from.part);
    const next = this.shot(t, to.pace, room, to.part);
    const eased = s * s * (3 - 2 * s);
    const pose = between(this.#carried(old.pose, next.pose.home, t), next.pose, eased);
    const spot = this.#space.craft(to.part.follow, t);
    const least = spot ? holding(pose, this.#space.move(spot.p, spot.home, pose.home, t), room) : 0;
    const back = Math.max(0, least - pose.far) * Math.min(1, s * 8);
    return {
      pose: { ...pose, far: pose.far + back },
      memory: {
        ...next.memory,
        back: old.memory.back * (next.memory.back / old.memory.back) ** eased,
        forth: old.memory.forth * (next.memory.forth / old.memory.forth) ** eased,
      },
    };
  }

  /** The same pose, told in the axes of the other body. */
  #carried(pose: Pose, home: Home, t: number): Pose {
    if (pose.home === home) return pose;
    const turn = (v: Vec) => this.#space.turn(v, pose.home, home, t);
    return {
      home,
      target: this.#space.move(pose.target, pose.home, home, t),
      back: turn(pose.back),
      up: turn(pose.up),
      far: pose.far,
    };
  }

  /** The whole ball, with the ship on its way around. */
  #globe(home: Home, t: number, room: Room): Shot {
    const space = this.#space;
    if (home === 'moon') {
      const { east, north, p } = space.file.site as unknown as Record<string, Vec>;
      const up = unit(p as Vec);
      const back = unit(add(add(mul(up, 0.9), mul(east as Vec, 0.12)), mul(north as Vec, 0.2)));
      const far = fitted(2080, 2080, room);
      return {
        pose: { home, target: [0, 0, 0], back, up: upright(north as Vec, back), far },
        memory: { back: 2600, forth: 1500 },
      };
    }
    const axis = space.earthAxes(t)[2];
    // From where most of the day side can be seen, and a little of the night.
    const back = unit(add(space.sun(t), add(mul(cross(axis, space.sun(t)), 0.55), mul(axis, 0.1))));
    return {
      pose: {
        home,
        target: [0, 0, 0],
        back,
        up: upright(axis, back),
        far: fitted(7600, 7600, room),
      },
      memory: { back: 2600, forth: 1500 },
    };
  }

  #launch({ t, spot, local: { up, right }, room }: Scene): Shot {
    // Close enough to see the rocket, then away with the curve of the Earth.
    const far = curve(t, [
      [0, 0.26],
      [14, 0.42],
      [60, 2.2],
      [162, 14],
      [300, 130],
      [549, 1100],
      [709, 9000],
    ]);
    const lift = curve(
      t,
      [
        [0, -8],
        [40, -6],
        [110, 4],
        [300, 14],
        [709, 38],
      ],
      false,
    );
    const tall = 0.052 * Math.max(0, 1 - t / 160);
    const back = tilted(right, up, lift);
    return {
      pose: {
        home: 'sky',
        target: add(spot.p, mul(up, tall)),
        back,
        up: upright(up, back),
        far: far * narrow(room),
      },
      memory: { back: 3000, forth: 500 },
    };
  }

  /** Two bodies and the way between them, in their true distance. */
  #coast({ t, s, part, spot, room }: Scene): Shot {
    const space = this.#space;
    const moon = space.moon(t);
    const out = t < space.length / 2;
    const start = this.#globe('sky', t, room).pose;
    const site = this.#globe('moon', t, room).pose;
    const near: Pose = {
      home: 'sky',
      target: moon,
      back: space.turn(site.back, 'moon', 'sky', t),
      up: space.turn(site.up, 'moon', 'sky', t),
      far: site.far,
    };
    // The Moon moves on while they fly, so both of its places belong into the picture.
    const [first, last] = [space.moon(part.start), space.moon(part.end)];
    const line = unit(add(first, last));
    const above = unit(beside(space.earthAxes(t)[2], line));
    const back = unit(add(above, mul(cross(line, above), -0.5)));
    const tall = room.aspect * (room.wide / room.high) < 1;
    const [long, across] = [len(first) * 0.56, len(first) * 0.36];
    const whole: Pose = {
      home: 'sky',
      target: mul(line, len(first) * 0.48),
      back,
      // On a narrow screen the way leads upwards, on a wide one to the right.
      up: tall ? upright(line, back) : upright(unit(cross(back, line)), back),
      far: tall ? fitted(across, long, room) : fitted(long, across, room),
    };
    const [from, to] = out ? [start, near] : [near, start];
    const chain: [number, Pose][] = [
      [0.02, from],
      [0.34, whole],
      [0.68, whole],
      [0.99, to],
    ];
    const pose = chained(s, chain);
    const ship = space.move(spot.p, spot.home, pose.home, t);
    return {
      pose: { ...pose, far: Math.max(pose.far, holding(pose, ship, room)) },
      memory: {
        back: (part.end - part.start) * 2,
        forth: (part.end - part.start) * 0.9,
        since: part.start - 9000,
        until: part.end + 9000,
      },
    };
  }

  /** Close to the ship, with what it leaves or what it is heading for behind it. */
  #companion({ t, spot, part, room }: Scene): Shot {
    const space = this.#space;
    const away = part.what === 'coast' && spot.home === 'sky' ? this.#leaving(t, spot) : null;
    const { up, right, ahead } = local(spot, space, t);
    const back = away
      ? unit(add(away, add(mul(right, 0.12), mul(up, 0.05))))
      : tilted(unit(add(mul(right, 0.8), mul(ahead, -0.6))), up, 16);
    return {
      pose: {
        home: spot.home,
        target: spot.p,
        back,
        up: upright(space.earthAxes(t)[2], back),
        far: 0.034 * narrow(room),
      },
      memory: { back: 2600, forth: 1500 },
    };
  }
  /** Away from the body that fills more of the sky, so that it stands behind the ship. */
  #leaving(t: number, spot: Spot): Vec {
    const moon = sub(this.#space.moon(t), spot.p);
    const bigger = EARTH / len(spot.p) > this.#space.file.radius / len(moon);
    return bigger ? unit(spot.p) : mul(unit(moon), -1);
  }

  /** Both ships in one picture, for as long as they are close. */
  #together({ t, spot, local: { up, right, ahead }, room }: Scene): Shot {
    const other = this.#space.craft('columbia', t);
    const gap = other ? len(sub(other.p, spot.p)) : 0;
    const share = gap < 3 ? 0.5 : 0;
    const back = tilted(unit(add(mul(right, 0.9), mul(ahead, -0.45))), up, 20);
    return {
      pose: {
        home: spot.home,
        target: other ? mixed(spot.p, other.p, share) : spot.p,
        back,
        up: upright(up, back),
        far: Math.max(0.04, share > 0 ? gap * 1.9 : 0.05) * narrow(room),
      },
      memory: { back: 1500, forth: 900 },
    };
  }

  #descent({ t, part, spot, local: { up, right, ahead }, room }: Scene): Shot {
    const s = t - part.start;
    const far = curve(s, [
      [0, 1500],
      [70, 0.06],
      [430, 0.045],
      [512, 0.06],
      [600, 0.11],
      [690, 0.07],
      [755, 0.036],
    ]);
    // First beside the lander, then behind it when the landing site comes into view.
    const turn = curve(
      s,
      [
        [0, 80],
        [430, 62],
        [520, 24],
        [650, 40],
        [755, 100],
      ],
      false,
    );
    const lift = curve(
      s,
      [
        [0, 50],
        [70, 14],
        [500, 14],
        [560, 24],
        [690, 13],
        [755, 9],
      ],
      false,
    );
    const a = (turn * Math.PI) / 180;
    // South of the path: the same side from which the walk is shown later.
    const flat = unit(add(mul(ahead, -Math.cos(a)), mul(right, -Math.sin(a))));
    const back = tilted(flat, up, lift);
    return {
      pose: {
        home: 'moon',
        target: add(spot.p, mul(up, 0.0035)),
        back,
        up: upright(up, back),
        far: far * narrow(room),
      },
      memory: { back: 2600, forth: 900 },
    };
  }

  /** The landing site from the south, as on a map: north is at the back. */
  #site({ t, part, room }: Scene): Shot {
    const { site, voyage } = this.#space.file;
    const [p, east, north] = [site.p, site.east, site.north] as [Vec, Vec, Vec];
    const up = unit(p);
    const people = voyage.walks.flatMap(({ path }) => {
      const at = whereabouts(path, t);
      return at ? [at.at] : [];
    });
    const all: [number, number][] = [[0, 0], ...people];
    const [xs, ys] = [all.map(([x]) => x), all.map(([, y]) => y)];
    const middle = (list: number[]) => (Math.min(...list) + Math.max(...list)) / 2;
    const spread = (list: number[]) => (Math.max(...list) - Math.min(...list)) / 2;
    const walk = part.what === 'walk';
    const far = walk
      ? fitted(spread(xs) + 7, Math.max(6.5, spread(ys) * 0.6 + 5), room) / 1000
      : 0.036 * narrow(room);
    const lift = walk ? 24 : 10;
    const angle =
      ((walk ? 198 : 214 - ((t - part.start) / (part.end - part.start)) * 26) * Math.PI) / 180;
    const flat = add(mul(east, Math.sin(angle)), mul(north, Math.cos(angle)));
    const back = tilted(flat, up, lift);
    const target = add(
      add(p, mul(up, walk ? 0.0012 : 0.0032)),
      add(mul(east, walk ? middle(xs) / 1000 : 0), mul(north, walk ? middle(ys) / 1000 : 0)),
    );
    return {
      pose: { home: 'moon', target, back, up: upright(up, back), far },
      memory: { back: 2600, forth: 900 },
    };
  }

  #ascent({ t, s, part, spot, local: { up }, room }: Scene): Shot {
    const { site } = this.#space.file;
    const [east, north] = [site.east, site.north] as [Vec, Vec];
    const since = t - part.start;
    const far = curve(since, [
      [0, 0.036],
      [10, 0.06],
      [60, 0.12],
      [200, 0.16],
      [330, 6],
      [435, 1600],
    ]);
    const angle = ((192 + 40 * s) * Math.PI) / 180;
    const flat = unit(beside(add(mul(east, Math.sin(angle)), mul(north, Math.cos(angle))), up));
    const back = tilted(
      flat,
      up,
      curve(
        since,
        [
          [0, 9],
          [60, 14],
          [200, 22],
          [435, 55],
        ],
        false,
      ),
    );
    return {
      pose: {
        home: 'moon',
        target: add(spot.p, mul(up, 0.004)),
        back,
        up: upright(up, back),
        far: far * narrow(room),
      },
      memory: { back: 2600, forth: 1500 },
    };
  }

  #entry({ t, part, spot, local: { up, right, ahead }, room }: Scene): Shot {
    const since = t - part.start;
    const far = curve(since, [
      [0, 9000],
      [420, 1800],
      [800, 0.05],
      [1380, 0.045],
      [1440, 0.13],
      [1762, 0.13],
    ]);
    // The parachutes stand high above the capsule.
    const chutes = Math.max(0, Math.min(1, (since - 1380) / 60)) * 0.024;
    const back = tilted(
      unit(add(mul(right, -0.9), mul(ahead, 0.35))),
      up,
      curve(
        since,
        [
          [0, 40],
          [800, 12],
          [1762, 7],
        ],
        false,
      ),
    );
    return {
      pose: {
        home: 'sky',
        target: add(spot.p, mul(up, chutes)),
        back,
        up: upright(up, back),
        far: far * narrow(room),
      },
      memory: { back: 3000, forth: 900 },
    };
  }
}

interface Scene {
  t: number;
  /** How much of this part has passed, from 0 to 1. */
  s: number;
  part: Part;
  spot: Spot;
  room: Room;
  local: { up: Vec; ahead: Vec; right: Vec };
}

/** Up, ahead and right for somebody in the ship. */
export function local(spot: Spot, space: Space, t: number): Scene['local'] {
  const up = unit(spot.p);
  let { v } = spot;
  if (spot.home === 'sky') {
    // Close to the Earth what counts is the way over the ground, and the ground turns.
    const share = Math.max(0, 1 - (len(spot.p) - EARTH) / 400);
    const axis = space.earthAxes(t)[2];
    v = sub(v, mul(cross(axis, spot.p), space.file.earth.spin * share));
  }
  let ahead = beside(v, up);
  if (len(ahead) < 0.002) {
    const { east } = space.file.site as unknown as { east: Vec };
    // Straight up there is no ahead. The Moon knows the way of the landing, the Earth its east.
    ahead = spot.home === 'moon' ? mul(east, -1) : cross(space.earthAxes(t)[2], up);
  }
  ahead = unit(beside(ahead, up));
  return { up, ahead, right: cross(ahead, up) };
}

/** Where somebody is on foot, and which way and how fast in metres per second. */
export function whereabouts(
  path: { t: string; at: [number, number] }[],
  t: number,
): { at: [number, number]; way: [number, number]; speed: number; gone: number } | null {
  let gone = 0;
  for (const [i, b] of path.entries()) {
    const a = path[i - 1];
    if (!a) {
      if (t < secondsOf(b.t)) return null;
      continue;
    }
    const [t0, t1] = [secondsOf(a.t), secondsOf(b.t)];
    const [dx, dy] = [b.at[0] - a.at[0], b.at[1] - a.at[1]];
    const far = Math.hypot(dx, dy);
    if (t > t1) {
      gone += far;
      continue;
    }
    // They stay for most of the time and then go at an easy pace, three metres in two seconds.
    const walk = Math.min(t1 - t0, Math.max(3, far / 0.55));
    const x = Math.max(0, Math.min(1, (t - (t1 - walk)) / walk));
    return {
      at: [a.at[0] + dx * x, a.at[1] + dy * x],
      way: [dx, dy],
      speed: x > 0 && x < 1 ? far / walk : 0,
      gone: gone + far * x,
    };
  }
  return null;
}

/** So far away that something of this size fills the free part of the picture. */
const fitted = (halfWide: number, halfHigh: number, { aspect, wide, high }: Room): number =>
  Math.max(halfHigh / (TAN * high), halfWide / (TAN * aspect * wide));

/** How far back one has to be, so that a place away from the target is in the picture as well. */
function holding({ target, back, up }: Pose, p: Vec, { aspect, wide, high }: Room): number {
  const d = sub(p, target);
  const right = unit(cross(up, back));
  const across = Math.abs(dot(d, right)) / (aspect * wide);
  const along = Math.abs(dot(d, cross(back, right))) / high;
  return dot(d, back) + Math.max(across, along) / (TAN * 0.86);
}

/** Shots are made for a wide screen. A narrow one steps back. */
const narrow = ({ aspect, wide, high }: Room): number =>
  Math.max(1, Math.min(2.2, 1.15 / (aspect * wide))) * Math.min(1.5, 1 / high);

const upright = (up: Vec, back: Vec): Vec => unit(beside(up, back));

/** Lifts a flat direction by some degrees. */
function tilted(flat: Vec, up: Vec, degrees: number): Vec {
  const a = (degrees * Math.PI) / 180;
  return add(mul(flat, Math.cos(a)), mul(up, Math.sin(a)));
}

const smooth = (x: number) => x * x * (3 - 2 * x);

/** A smooth line through a few points. Distances change by factors, not by sums. */
function curve(x: number, points: [number, number][], factors = true): number {
  const i = points.findIndex(([at]) => x < at);
  const [first, last] = [points[0], points.at(-1)];
  if (i === 0) return first?.[1] ?? 0;
  if (i < 0) return last?.[1] ?? 0;
  const [[x0, y0], [x1, y1]] = points.slice(i - 1, i + 1) as [[number, number], [number, number]];
  const s = smooth((x - x0) / (x1 - x0));
  return factors ? y0 * (y1 / y0) ** s : y0 + (y1 - y0) * s;
}

function chained(s: number, points: [number, Pose][]): Pose {
  const i = points.findIndex(([at]) => s < at);
  if (i === 0) return (points[0] as [number, Pose])[1];
  if (i < 0) return (points.at(-1) as [number, Pose])[1];
  const [[s0, a], [s1, b]] = points.slice(i - 1, i + 1) as [[number, Pose], [number, Pose]];
  return between(a, b, smooth((s - s0) / (s1 - s0)));
}
