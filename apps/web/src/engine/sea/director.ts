import type { Hour, SinkingFile } from '@atlas/format';
import { type Pose, type Room, TAN } from '../camera.ts';
import { add, mul, smooth, type Vec } from '../vector.ts';
import type { Fleet } from './fleet.ts';
import { gliding, type Motion } from './motion.ts';

const RAD = Math.PI / 180;

/** Seconds in which each part is played. The last minutes of the ship get the most. */
const LENGTH: Record<Hour, number> = {
  voyage: 12,
  collision: 16,
  waiting: 15,
  boats: 42,
  'last-boats': 58,
  end: 80,
  adrift: 40,
  rescue: 48,
};

/** Metres that the camera stays above the water. */
const LOWEST = 3;

export interface Part {
  what: Hour;
  start: number;
  end: number;
  /** Seconds of that night per second of viewing. */
  pace: number;
}

/**
 * Where to stand at a moment: around the ship in degrees from the bow, to port and on, degrees
 * above the water, metres of the scene from side to side, and what stands in the middle.
 */
interface Mark {
  /** How much of a part has passed. */
  s: number;
  around: number;
  above: number;
  wide: number;
  /** Metres from the bow, and above the water. */
  along: number;
  high: number;
}

/**
 * One long shot. While the boats leave, it walks around the ship and is on the side where they go:
 * starboard in front, over the bow to port, around the stern to starboard, and back to port. The
 * end is seen from the side, as those in the boats saw it.
 */
const SHOT: Partial<Record<Hour, Mark[]>> = {
  voyage: [
    { s: 0, around: -24, above: 4, wide: 250, along: 90, high: 15 },
    { s: 1, around: -40, above: 5, wide: 230, along: 90, high: 13 },
  ],
  collision: [
    { s: 0.3, around: -46, above: 16, wide: 190, along: 34, high: 6 },
    { s: 0.62, around: -88, above: 19, wide: 230, along: 84, high: 5 },
    { s: 1, around: -118, above: 13, wide: 300, along: 150, high: 8 },
  ],
  waiting: [{ s: 0.5, around: -98, above: 9, wide: 330, along: 125, high: 16 }],
  boats: [
    { s: 0, around: -66, above: 7, wide: 118, along: 92, high: 13 },
    { s: 0.34, around: -52, above: 6, wide: 108, along: 84, high: 13 },
    { s: 0.52, around: 6, above: 8, wide: 120, along: 66, high: 14 },
    { s: 0.68, around: 58, above: 6, wide: 104, along: 82, high: 12 },
    { s: 1, around: 84, above: 7, wide: 150, along: 140, high: 13 },
  ],
  'last-boats': [
    { s: 0.12, around: 122, above: 6, wide: 104, along: 192, high: 13 },
    { s: 0.23, around: 182, above: 9, wide: 116, along: 196, high: 14 },
    { s: 0.34, around: 238, above: 6, wide: 100, along: 186, high: 13 },
    { s: 0.48, around: 284, above: 8, wide: 160, along: 130, high: 13 },
    { s: 0.6, around: 352, above: 8, wide: 130, along: 56, high: 11 },
    { s: 0.76, around: 418, above: 6, wide: 124, along: 82, high: 11 },
    { s: 1, around: 436, above: 6, wide: 180, along: 104, high: 13 },
  ],
  end: [
    { s: 0.35, around: 446, above: 4.4, wide: 240, along: 136, high: 17 },
    { s: 0.76, around: 455, above: 2.6, wide: 270, along: 150, high: 24 },
    { s: 0.9, around: 459, above: 2, wide: 260, along: 172, high: 34 },
    { s: 1, around: 461, above: 1.8, wide: 220, along: 176, high: 26 },
  ],
  adrift: [
    { s: 0.12, around: 464, above: 2.6, wide: 170, along: 176, high: 5 },
    { s: 0.45, around: 484, above: 17, wide: 300, along: 176, high: 0 },
    { s: 0.7, around: 418, above: -7, wide: 400, along: 176, high: 48 },
    { s: 1, around: 440, above: -5, wide: 440, along: 176, high: 40 },
  ],
  rescue: [{ s: 0.1, around: 500, above: 5, wide: 520, along: 176, high: 18 }],
};

/** The morning is seen from the west, with the other ship in the middle. */
const MORNING = [
  { s: 0.22, around: 236, above: 3.4, wide: 420, high: 18 },
  { s: 0.5, around: 256, above: 4.4, wide: 330, high: 17 },
  { s: 1, around: 98, above: 7, wide: 430, high: 16 },
];

/** Decides from where to look at each moment. Only time and the room decide, never the frame before. */
export class Director {
  readonly parts: Part[];
  readonly #motion: Motion;
  readonly #fleet: Fleet;
  readonly #ship: Record<Exclude<keyof Mark, 's'>, (t: number) => number>;
  readonly #still: Vec;

  constructor(motion: Motion, fleet: Fleet) {
    this.#motion = motion;
    this.#fleet = fleet;
    const { file } = motion;
    this.parts = partsOf(file);
    const marks = this.parts.flatMap(({ what, start, end }) =>
      (SHOT[what] ?? []).map(({ s, ...mark }) => ({ ...mark, t: start + (end - start) * s })),
    );
    this.#ship = {
      around: gliding(marks, 'around'),
      above: gliding(marks, 'above'),
      wide: gliding(marks, 'wide'),
      along: gliding(marks, 'along'),
      high: gliding(marks, 'high'),
    };
    this.#still = motion.place(file.length);
  }

  part(t: number): Part {
    return (this.parts.findLast(({ start }) => t >= start) ?? this.parts[0]) as Part;
  }

  shot(t: number, room: Room): Pose {
    const part = this.part(t);
    const ship = this.#ship;
    const { pivot } = this.#motion.file.ship;
    const heading = this.#motion.heading(t);
    const h = heading * RAD;
    const ahead = pivot - ship.along(t);
    const place = this.#motion.place(t);
    let target: Vec = add(place, [Math.sin(h) * ahead, Math.cos(h) * ahead, ship.high(t)]);
    let compass = heading - ship.around(t);
    let above = ship.above(t);
    let wide = ship.wide(t);
    if (part.what === 'rescue') {
      const s = (t - part.start) / (part.end - part.start);
      const k = smooth((s + 0.01) / 0.13);
      const morning = (key: 'around' | 'above' | 'wide' | 'high') =>
        gliding(
          MORNING.map(({ s: at, ...mark }) => ({ ...mark, t: at })),
          key,
        )(s);
      const [e, n] = this.#fleet.harbour;
      target = add(mul(target, 1 - k), mul([e, n, morning('high')], k));
      compass += turn(morning('around') - compass) * k;
      above += (morning('above') - above) * k;
      wide *= (morning('wide') / wide) ** k;
    }
    // On a narrow screen the sides are cut before everything becomes tiny.
    const seen = 2 * TAN * Math.max(room.aspect * room.wide, 0.95 * room.high);
    const [a, b] = [compass * RAD, above * RAD];
    const back: Vec = [Math.sin(a) * Math.cos(b), Math.cos(a) * Math.cos(b), Math.sin(b)];
    const far = wide / seen;
    // Whoever looks up at the sky from far away would have to stand under water.
    const eye = target[2] + back[2] * far;
    if (eye < LOWEST) target = add(target, [0, 0, LOWEST - eye]);
    return { home: 'sea', target, back, up: [0, 0, 1], far };
  }

  /** Where the ship lay at last. */
  get still(): Vec {
    return this.#still;
  }
}

/** The shorter way around. */
const turn = (degrees: number) => ((((degrees + 180) % 360) + 360) % 360) - 180;

function partsOf(file: SinkingFile): Part[] {
  return file.phases.map(({ t, what }, i) => {
    const end = file.phases[i + 1]?.t ?? file.length;
    return { what, start: t, end, pace: (end - t) / LENGTH[what] };
  });
}
