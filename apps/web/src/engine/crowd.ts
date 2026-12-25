import { type Instant, parseDate, parseSpan } from '@atlas/chronology';
import type { Scene } from '@atlas/format';
import { toMercator } from './gl.ts';

/**
 * People in a scene. Each light stands for ten of them, where somebody counted. Every light
 * follows from the time alone, so that a scene runs backwards as well and looks the same for all.
 */
export const PEOPLE_PER_LIGHT = 10;

const MINUTE = 1 / 1440;
/** Kilometres per hour, on foot in a crowd. */
const PACE = 4.6;
/** Lights per minute where nobody counted. Enough to see the way, too few to look like a number. */
const TRICKLE = { checked: 1, opened: 4 };
/** After a week it is no longer the news that people pass. */
const WEEK = 7;

type Point = [number, number];

/** A day without a clock stands for its middle. */
export function momentOf(text: string): Instant {
  const { precision, earliest, latest } = parseDate(text);
  return precision === 'minute' ? earliest : (earliest + latest) / 2;
}

export interface Light {
  x: number;
  y: number;
  /** 0 to 1. */
  glow: number;
}

interface Path {
  points: Point[];
  /** Metres from the start to each point. */
  lengths: number[];
}

interface Flow {
  /** From a little in front of the gate to the end of the way. */
  path: Path;
  checked: Instant;
  opened: Instant;
  counted: { start: Instant; end: Instant; perMinute: number }[];
  seed: number;
}

interface Waiting {
  path: Path;
  counts: { t: Instant; people: number }[];
  until: Instant;
  seed: number;
}

export interface Crowd {
  flows: Flow[];
  waiting: Waiting[];
  /** Mercator units per metre, the same in all of a city. */
  metre: number;
}

/** How far in front of a gate its lights appear, in metres. */
const BEFORE = 120;

export function crowdOf(scene: Scene): Crowd {
  const lat = scene.gates[0]?.at[1] ?? scene.crowds[0]?.at[1] ?? 0;
  const metre = 1 / (40075016.7 * Math.cos((lat * Math.PI) / 180));
  const pathOf = (positions: readonly (readonly [number, number])[]): Path => {
    const points = positions.map(([lon, latitude]) => toMercator(lon, latitude));
    const lengths = [0];
    for (let i = 1; i < points.length; i++) {
      const [a, b] = [points[i - 1] as Point, points[i] as Point];
      lengths.push((lengths[i - 1] ?? 0) + Math.hypot(b[0] - a[0], b[1] - a[1]) / metre);
    }
    return { points, lengths };
  };
  return {
    metre,
    flows: scene.gates.map(({ at, way, checked, opened, passed }, i) => {
      const whole = pathOf(way);
      const begin = Math.max(0, nearest(whole, toMercator(at[0], at[1])) - BEFORE);
      const open = momentOf(opened.t);
      return {
        path: from(whole, begin),
        checked: checked ? momentOf(checked.t) : open,
        opened: open,
        counted: passed.map(({ time, people }) => {
          const { start, end } = parseSpan(time);
          const [a, b] = [start.earliest, end?.latest ?? start.latest];
          return { start: a, end: b, perMinute: (people / PEOPLE_PER_LIGHT) * (MINUTE / (b - a)) };
        }),
        seed: i + 1,
      };
    }),
    waiting: scene.crowds.map(({ at, along, counts, until }, i) => ({
      path: pathOf([at, along]),
      counts: counts.map(({ t, people }) => ({ t: momentOf(t), people })),
      until: momentOf(until),
      seed: 101 + i,
    })),
  };
}

/** The part of a path that is left after some metres. */
function from({ points, lengths }: Path, metres: number): Path {
  const i = Math.max(
    1,
    lengths.findIndex((l) => l > metres),
  );
  const start = pointAt({ points, lengths }, metres);
  return {
    points: [start.at, ...points.slice(i)],
    lengths: [0, ...lengths.slice(i).map((l) => l - metres)],
  };
}

/** Metres along the path to the point next to `p`. */
function nearest({ points, lengths }: Path, p: Point): number {
  let best = Number.POSITIVE_INFINITY;
  let metres = 0;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1] as Point, points[i] as Point];
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const square = dx * dx + dy * dy;
    const t = Math.max(
      0,
      Math.min(1, square ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / square : 0),
    );
    const d = Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
    if (d >= best) continue;
    best = d;
    const [m, n] = [lengths[i - 1] ?? 0, lengths[i] ?? 0];
    metres = m + (n - m) * t;
  }
  return metres;
}

function pointAt({ points, lengths }: Path, metres: number): { at: Point; aside: Point } {
  let i = 1;
  while (i < points.length - 1 && (lengths[i] ?? 0) < metres) i++;
  const [a, b] = [points[i - 1] as Point, points[i] as Point];
  const [m, n] = [lengths[i - 1] ?? 0, lengths[i] ?? 0];
  const t = n > m ? (metres - m) / (n - m) : 0;
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const length = Math.hypot(dx, dy) || 1;
  return { at: [a[0] + dx * t, a[1] + dy * t], aside: [-dy / length, dx / length] };
}

/** A number from 0 to 1 that is always the same for the same light. */
function chance(a: number, b: number, c: number): number {
  const x = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
  return x - Math.floor(x);
}

/** How many people wait at a place. They gather before somebody counts them, and leave at the end. */
export function waitingAt({ counts, until }: Pick<Waiting, 'counts' | 'until'>, now: Instant) {
  const first = counts[0];
  if (!first) return 0;
  const gather = 30 * MINUTE;
  const leave = 20 * MINUTE;
  if (now <= first.t - gather || now >= until + leave) return 0;
  if (now < first.t) return first.people * (1 - (first.t - now) / gather);
  const i = counts.findLastIndex(({ t }) => t <= now);
  const [a, b] = [counts[i] ?? first, counts[i + 1]];
  const people = b ? a.people + (b.people - a.people) * ((now - a.t) / (b.t - a.t)) : a.people;
  return now > until ? people * (1 - (now - until) / leave) : people;
}

/** Lights that set out from a gate in the minute with this number. */
function setOut({ checked, opened, counted }: Flow, minute: number): number {
  const t = (minute + 0.5) * MINUTE;
  if (t < checked) return 0;
  const known = counted.find(({ start, end }) => t >= start && t < end);
  if (known) return known.perMinute;
  if (t < opened) return TRICKLE.checked;
  return TRICKLE.opened * Math.max(0, 1 - (t - opened) / WEEK);
}

/** Every light there is at this moment. `wall` lets those who wait shift from foot to foot. */
export function lightsAt({ flows, waiting, metre }: Crowd, now: Instant, wall: number): Light[] {
  const lights: Light[] = [];
  for (const flow of flows) {
    if (now < flow.checked || now > flow.opened + WEEK * 1.1) continue;
    const { path, seed } = flow;
    const length = path.lengths.at(-1) ?? 0;
    const slowest = length / ((PACE * 0.75 * 1000) / 60);
    const minute = Math.floor(now / MINUTE);
    for (let m = minute - Math.ceil(slowest); m <= minute; m++) {
      const rate = setOut(flow, m);
      // The day number would leave no digits for the chance, so it is folded.
      const row = ((m % 9973) + 9973) % 9973;
      const count = Math.floor(rate) + (chance(row, seed, 0) < rate % 1 ? 1 : 0);
      for (let k = 0; k < count; k++) {
        const left = (now / MINUTE - m - chance(row, k, seed)) * ((PACE * 1000) / 60);
        const metres = left * (0.75 + 0.5 * chance(k, row, seed + 1));
        if (metres < 0 || metres > length) continue;
        const { at, aside } = pointAt(path, metres);
        // Through the gate shoulder to shoulder, and then with more and more room.
        const spread = 7 + Math.min(28, Math.max(0, metres - BEFORE) * 0.03);
        const off = (chance(row, k, seed + 2) - 0.5) * 2 * spread * metre;
        const edge = Math.min(metres / 40, (length - metres) / (length * 0.35), 1);
        lights.push({
          x: at[0] + aside[0] * off,
          y: at[1] + aside[1] * off,
          glow: Math.max(0, edge) * (0.55 + 0.45 * chance(k, seed, row)),
        });
      }
    }
  }
  for (const { path, seed, counts, until } of waiting) {
    const people = waitingAt({ counts, until }, now);
    if (people <= 0) continue;
    const length = path.lengths.at(-1) ?? 0;
    const most = Math.max(...counts.map((c) => c.people));
    // A larger crowd reaches further back.
    const depth = length * Math.min(1, 0.25 + 0.75 * Math.sqrt(people / most));
    const count = Math.ceil(people / PEOPLE_PER_LIGHT);
    // Ten people need room, and on a square there is some to the sides as well.
    const wide = Math.max(20, Math.min(90, (count * 60) / Math.max(1, depth)));
    for (let k = 0; k < count; k++) {
      const metres = depth * chance(k, seed, 3) ** 1.6;
      const { at, aside } = pointAt(path, metres);
      const sway = Math.sin(wall * (0.6 + chance(k, seed, 4)) + k) * 1.2;
      const off = ((chance(k, seed, 5) - 0.5) * wide + sway) * metre;
      lights.push({
        x: at[0] + aside[0] * off,
        y: at[1] + aside[1] * off,
        glow: 0.5 + 0.4 * chance(k, seed, 6),
      });
    }
  }
  return lights;
}
