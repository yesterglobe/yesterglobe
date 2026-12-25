import type { Leg, Voyage, VoyagePoint } from '@atlas/format';
import { fall, gravity, type State } from './gravity.ts';
import { EARTH_SPIN, Heavens } from './sky.ts';
import {
  add,
  compass,
  cross,
  direction,
  dot,
  length,
  mul,
  outward,
  RAD,
  sub,
  unit,
  type Vector,
} from './vector.ts';

const KILOMETRES: Record<string, number> = {
  km: 1,
  m: 0.001,
  nmi: 1.852,
  ft: 0.000_304_8,
  'km/s': 1,
  'm/s': 0.001,
  'ft/s': 0.000_304_8,
};
/** "62.9 nmi" in kilometres, "5333.8 ft/s" in kilometres per second. */
export function kilometres(quantity: string): number {
  const [number, unitName = ''] = quantity.split(' ');
  const factor = KILOMETRES[unitName];
  if (factor === undefined) throw new Error(`"${unitName}" is not a unit`);
  return Number(number) * factor;
}

/** "102:45:40" in seconds. */
export function seconds(time: string): number {
  const [h = 0, m = 0, s = 0] = time.split(':').map(Number);
  return h * 3600 + m * 60 + s;
}

/** So far from the Moon its own axes are of no more use than those of the sky. */
const REACH = 66_000;

export interface Course {
  legs: Leg[];
  /** Where a free fall from one point misses the next one, in kilometres. */
  misses: { t: string; until: string; km: number }[];
}

type Point = VoyagePoint & { seconds: number };

/** Turns the points that sources know into a path without gaps. */
export function chart(voyage: Voyage, heavens: Heavens, id: string): Course {
  const craft = voyage.crafts.find((c) => c.id === id);
  if (!craft) throw new Error(`no craft "${id}"`);
  const zero = Date.parse(voyage.zero) / 1000;
  const radius = kilometres(voyage.site.radius);
  const points = craft.path.map((p): Point => ({ ...p, seconds: seconds(p.t) }));
  const misses: Course['misses'] = [];

  const place = (p: Point): Vector => {
    if (p.landed) return mul(direction(...voyage.site.at), radius);
    if (!p.at || p.altitude === undefined) throw new Error(`${id} ${p.t}: where is it?`);
    const geocentric = p.latitude === 'geocentric';
    const body = p.around ?? 'earth';
    return Heavens.place(body, p.at, kilometres(p.altitude), { radius, geocentric });
  };
  /** In the sky, with the speed from the source if there is one. */
  const state = (p: Point): State & { known: boolean } => {
    const t = zero + p.seconds;
    const moon = p.landed || p.around === 'moon';
    const frame = moon ? heavens.moonFrame(t) : heavens.earthFrame(t);
    const spot = place(p);
    const r = outward(frame, spot);
    const { speed, climb, heading } = p;
    const known = speed !== undefined && climb !== undefined && heading !== undefined;
    let v: Vector = [0, 0, 0];
    if (known) {
      const { east, north } = compass(unit(r), p.north === 'sky' ? [0, 0, 1] : frame[2]);
      const flat = kilometres(speed) * Math.cos(climb * RAD);
      v = add(
        mul(unit(r), kilometres(speed) * Math.sin(climb * RAD)),
        add(mul(north, flat * Math.cos(heading * RAD)), mul(east, flat * Math.sin(heading * RAD))),
      );
    }
    if (!moon) return { t, r, v, known };
    return { t, r: add(r, heavens.moon(t)), v: add(v, heavens.moonSpeed(t)), known };
  };

  const legs: Leg[] = [];
  const begin = (frame: Leg['frame']): Leg => ({ frame, t: [], p: [], v: [] });
  const write = (leg: Leg, { t, r, v }: State) => {
    const seen =
      leg.frame === 'moon' ? heavens.onMoon(t, r, v, gravity(heavens, t, r)) : { p: r, v };
    leg.t.push(round(t - zero, 2));
    leg.p.push(...seen.p.map((x) => round(x, 4)));
    leg.v.push(...seen.v.map((x) => round(x, 7)));
  };

  for (let i = 0; i < points.length - 1; ) {
    const from = points[i] as Point;
    const to = points[i + 1] as Point;
    if (to.seconds <= from.seconds) throw new Error(`${id} goes back in time at ${to.t}`);
    if (from.beside) {
      legs.push({ ...begin('sky'), t: [from.seconds, to.seconds], beside: from.beside });
      i++;
    } else if (from.landed && to.landed) {
      const p = place(from);
      legs.push({
        frame: 'moon',
        t: [from.seconds, to.seconds],
        p: [...p, ...p],
        v: Array(6).fill(0),
      });
      i++;
    } else if (from.next === 'coast') {
      const { at, miss } = fall(heavens, state(from), state(to));
      misses.push({ t: from.t, until: to.t, km: miss });
      legs.push(...fallen(at, zero + from.seconds, zero + to.seconds));
      i++;
    } else {
      let last = i + 1;
      while (points[last]?.next === 'thrust' && points[last + 1] && !points[last]?.landed) last++;
      const run = points.slice(i, last + 1);
      const states = run.map((p) => (p.at ? state(p) : null));
      if (states.every((s) => s?.known)) {
        const leg = begin(from.around === 'moon' ? 'moon' : 'sky');
        for (const s of states) if (s) write(leg, s);
        legs.push(leg);
      } else legs.push(steered(run));
      i = last;
    }
  }
  return { legs, misses };

  /** A free fall, seen from the sky and near the Moon from the Moon. */
  function fallen(at: (t: number) => State, start: number, end: number): Leg[] {
    const out: Leg[] = [];
    for (let t = start; ; ) {
      const now = at(t);
      const near = length(sub(now.r, heavens.moon(t)));
      const frame = near < REACH ? 'moon' : 'sky';
      if (out.at(-1)?.frame !== frame) {
        const before = out.at(-1);
        if (before) write(before, now);
        out.push(begin(frame));
      }
      write(out.at(-1) as Leg, now);
      if (t >= end) return out.filter((leg) => leg.t.length > 1);
      // A curve through few points is as good as one through many, as long as it bends little.
      const bend = Math.min(Math.sqrt(near ** 3 / 4902.8), Math.sqrt(length(now.r) ** 3 / 398_600));
      t = Math.min(end, t + Math.min(3600, 0.13 * bend));
    }
  }

  /** A path that an engine bends: along the shortest way over the ground, through known heights. */
  function steered(run: Point[]): Leg {
    const [first, last] = [run[0] as Point, run.at(-1) as Point];
    const moon = first.landed || first.around === 'moon';
    const [a, b] = [first, last].map((p) => unit(place(p))) as [Vector, Vector];
    const all = Math.acos(Math.min(1, dot(a, b)));
    const across = unit(sub(b, mul(a, dot(a, b))));
    /** How far along the way, as an angle. Some points only know a height. */
    const way = (p: Point): number | null => {
      if (p.landed) return p === first ? 0 : all;
      if (p.range !== undefined) {
        const angle = kilometres(p.range) / radius;
        return last.landed ? all - angle : angle;
      }
      if (!p.at) return null;
      return p === last ? all : Math.acos(Math.min(1, dot(a, unit(place(p)))));
    };
    const height = (p: Point): number | null =>
      p.landed ? 0 : p.altitude === undefined ? null : kilometres(p.altitude);
    /** A curve through those points that know something. */
    const curve = (of: (p: Point) => number | null, start?: number, end?: number) => {
      const known = run.flatMap((p) => {
        const y = of(p);
        return y === null ? [] : [{ x: p.seconds, y }];
      });
      return smooth(
        known.map((k) => k.x),
        known.map((k) => k.y),
        start,
        end,
      );
    };
    const speeds = [first, last].map((p, k) => {
      if (!p.speed || p.climb === undefined) return null;
      const v = kilometres(p.speed);
      const base = length(place(k === 0 ? first : last));
      const up = v * Math.sin(p.climb * RAD);
      if (moon) return { along: (v * Math.cos(p.climb * RAD)) / base, up };
      // Sources tell the speed against the stars, but the way over the ground turns with the Earth.
      const s = state(p);
      const north = heavens.earthFrame(s.t)[2];
      const past = length(sub(s.v, mul(cross(north, s.r), EARTH_SPIN)));
      return { along: Math.sqrt(Math.max(0, past * past - up * up)) / base, up };
    });
    const along = curve(way, speeds[0]?.along, speeds[1]?.along);
    const up = curve(height, speeds[0]?.up, speeds[1]?.up);
    const tilts = run.some((p) => p.tilt !== undefined);
    const tilt = curve((p) => p.tilt ?? null);
    const spot = (t: number): Vector => {
      const x = Math.max(0, Math.min(all, along(t)));
      const over = add(mul(a, Math.cos(x)), mul(across, Math.sin(x)));
      const h = Math.max(0, up(t));
      if (up(t) < -0.05)
        throw new Error(`${id} flies below the ground between ${first.t} and ${last.t}`);
      if (moon) return mul(over, radius + h);
      const lat = Math.asin(over[2]) / RAD;
      const lon = Math.atan2(over[1], over[0]) / RAD;
      const ground = Heavens.place('earth', [lon, lat], h, { radius, geocentric: true });
      return outward(heavens.earthFrame(zero + t), ground);
    };
    const leg = begin(moon ? 'moon' : 'sky');
    if (tilts) leg.tilt = [];
    const [start, end] = [first.seconds, last.seconds];
    for (let t = start; ; ) {
      const [t0, t1] = [Math.max(start, t - 0.5), Math.min(end, t + 0.5)];
      leg.t.push(round(t, 2));
      leg.p.push(...spot(t).map((x) => round(x, 5)));
      leg.v.push(...mul(sub(spot(t1), spot(t0)), 1 / (t1 - t0)).map((x) => round(x, 7)));
      if (leg.tilt) leg.tilt.push(round(tilt(t), 1));
      if (t >= end) break;
      // Close to the ground every second counts.
      t = Math.min(end, t + (up(t) < 1 ? 1 : 4));
    }
    return leg;
  }
}

const round = (x: number, digits: number) => Number(x.toFixed(digits));

/**
 * A curve through all points that never swings beyond them (Fritsch and Carlson), so that nobody
 * flies below the ground between two known heights.
 */
export function smooth(
  x: number[],
  y: number[],
  first?: number,
  last?: number,
): (x: number) => number {
  const n = x.length;
  const at = (list: number[], i: number) => list[i] ?? 0;
  if (n < 2) return () => at(y, 0);
  const h = x.slice(1).map((v, i) => v - at(x, i));
  const slope = h.map((w, i) => (at(y, i + 1) - at(y, i)) / w);
  const m = x.map((_, i) => {
    if (i === 0) return first ?? at(slope, 0);
    if (i === n - 1) return last ?? at(slope, n - 2);
    const [a, b] = [at(slope, i - 1), at(slope, i)];
    if (a * b <= 0) return 0;
    const [w1, w2] = [2 * at(h, i) + at(h, i - 1), at(h, i) + 2 * at(h, i - 1)];
    return (w1 + w2) / (w1 / a + w2 / b);
  });
  return (t) => {
    let i = 0;
    while (i < n - 2 && t > at(x, i + 1)) i++;
    const w = at(h, i);
    const s = Math.max(0, Math.min(1, (t - at(x, i)) / w));
    return (
      (1 + 2 * s) * (1 - s) ** 2 * at(y, i) +
      s * (1 - s) ** 2 * w * at(m, i) +
      s * s * (3 - 2 * s) * at(y, i + 1) +
      s * s * (s - 1) * w * at(m, i + 1)
    );
  };
}

/** Which way is east and north at the landing site, for everything that stands there. */
export function standpoint(at: [number, number], radius: number) {
  const up = direction(...at);
  return { p: mul(up, radius), ...compass(up, [0, 0, 1]) };
}
