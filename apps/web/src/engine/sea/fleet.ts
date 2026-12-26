import type { Lifeboat, SinkingFile } from '@atlas/format';
import { type Axes, add, inward, smooth, type Vec } from '../vector.ts';
import { DECK, half } from './lines.ts';
import { gliding, lying, type Motion } from './motion.ts';
import { chance } from './olympic.ts';

const RAD = Math.PI / 180;
/** Seconds from the deck to the water. Witnesses speak of a few minutes. */
export const LOWERING = 300;
/** Seconds in which a boat is swung out before it goes down. */
const SWING = 150;
/** Seconds a boat stays beside the ship that takes its people in. */
const ALONGSIDE = 900;
/** How a rowing boat lies on the water: its middle is a little above it. */
const AFLOAT = 0.32;

export interface Afloat {
  boat: Lifeboat;
  p: Vec;
  axes: Axes;
  /** Where it is: on board, on its ropes, or on the water. */
  state: 'deck' | 'ropes' | 'water';
  people: number;
  rowing: boolean;
}

interface Way {
  from: number;
  until: number;
  east: (t: number) => number;
  north: (t: number) => number;
}

/**
 * Where the boats are. When and from where they left is known, their ways over the water are not:
 * nobody drew a map that night. So they row away from their side of the ship, those who met come
 * together, and in the morning all of them go to the ship that came.
 */
export class Fleet {
  readonly #motion: Motion;
  readonly #file: SinkingFile;
  readonly #ways = new Map<string, Way>();
  /** Where the other ship stops. */
  readonly harbour: [number, number];
  /** When the ship was gone. */
  readonly #gone: number;

  constructor(motion: Motion) {
    this.#motion = motion;
    const { file } = motion;
    this.#file = file;
    this.#gone = file.broken?.stern.at(-1)?.t ?? file.attitude.at(-1)?.t ?? file.length;
    const first = [...file.boats].sort((a, b) => arrival(a) - arrival(b))[0];
    const near = first ? this.#rest(first) : ([300, -300] as const);
    this.harbour = [near[0] + 160, near[1] - 90];
    for (const boat of file.boats) this.#ways.set(boat.id, this.#way(boat));
  }

  /** How many are in a boat at a moment. */
  people(boat: Lifeboat, t: number): number {
    const { moves, rescue } = this.#file;
    if (t < boat.lowered) {
      // The boats filled in the minutes before.
      const s = (t - (boat.lowered - FILLING)) / FILLING;
      return boat.washed ? 0 : Math.round(boat.people * Math.max(0, Math.min(1, s)));
    }
    let people = boat.people;
    for (const move of moves) {
      if (move.t > t) break;
      if (move.to === boat.id) people += move.people;
      if (move.from === boat.id) people -= move.people;
    }
    const there = this.arrives(boat);
    if (rescue && there !== null) {
      const s = (t - there) / (ALONGSIDE * 0.8);
      people = Math.round(people * (1 - Math.max(0, Math.min(1, s))));
    }
    return people;
  }

  /** When a boat reaches the other ship. Where nobody wrote it down, it is one of those between. */
  arrives(boat: Lifeboat): number | null {
    const { rescue } = this.#file;
    if (!rescue || !boat.rescued) return null;
    if (boat.rescued.t !== null) return boat.rescued.t;
    const seed = this.#file.boats.indexOf(boat);
    return rescue.t + 2400 + chance(seed * 7 + 3) * 9000;
  }

  boats(t: number): Afloat[] {
    return this.#file.boats.flatMap((boat) => {
      const there = this.arrives(boat);
      if (there !== null && t > there + ALONGSIDE) return [];
      const at = this.#boat(boat, t);
      return at ? [{ boat, ...at, people: this.people(boat, t) }] : [];
    });
  }

  #boat(boat: Lifeboat, t: number): Omit<Afloat, 'boat' | 'people'> | null {
    const way = this.#ways.get(boat.id);
    if (!way) return null;
    if (t < way.from) return this.#hanging(boat, t);
    if (t > way.until) return null;
    const [e, n] = [way.east(t), way.north(t)];
    const [de, dn] = [way.east(t + 20) - e, way.north(t + 20) - n];
    const speed = Math.hypot(de, dn) / 20;
    const seed = this.#file.boats.indexOf(boat);
    // Without a way it lies as it came from the ship, and turns slowly.
    const lie =
      this.#motion.heading(way.from) + 40 * (chance(seed + 90) - 0.5) + (t - way.from) / 180;
    const heading = speed > 0.04 ? Math.atan2(de, dn) / RAD : lie;
    const over = boat.washed && boat.id === 'b' ? 180 : 0;
    return {
      p: [e, n, over ? -0.12 : boat.washed ? 0.1 : AFLOAT],
      axes: lying(heading, 0, over),
      state: 'water',
      rowing: speed > 0.04 && !boat.washed,
    };
  }

  #side(boat: Lifeboat): 1 | -1 {
    return boat.side === 'port' ? 1 : -1;
  }

  #hanging(boat: Lifeboat, t: number): Omit<Afloat, 'boat' | 'people'> {
    const motion = this.#motion;
    const piece = motion.piece(t, boat.at);
    const sign = this.#side(boat);
    const rail = half(boat.at, DECK.a);
    if (boat.washed)
      return {
        p: motion.onBoard(piece, boat.at, sign * 4.2, DECK.boat + 3.2),
        axes: piece.axes,
        state: 'deck',
        rowing: false,
      };
    const out = smooth((t - (boat.lowered - SWING)) / (SWING * 0.8));
    const down = Math.max(0, Math.min(1, (t - boat.lowered) / LOWERING));
    // The collapsible boats wait on the deck until the davits beside them are free.
    const inner = boat.kind === 'collapsible' ? rail - 4.6 : rail - 1.7;
    const y = inner + (rail + 1.75 - inner) * out;
    const top = motion.onBoard(
      piece,
      boat.at,
      sign * y,
      DECK.boat + 1.05 + Math.sin(out * Math.PI) * 1.1,
    );
    if (down === 0) return { p: top, axes: piece.axes, state: 'deck', rowing: false };
    const p: Vec = [top[0], top[1], top[2] + (AFLOAT - top[2]) * down];
    // It hangs straight down, but never through the side of the ship.
    const own = inward(piece.axes, [p[0] - piece.p[0], p[1] - piece.p[1], p[2] - piece.p[2]]);
    const least = half(-own[0], Math.min(DECK.a, own[2])) + 1.6;
    if (own[1] * sign < least) {
      const [e, n] = add(p, [
        piece.axes[1][0] * (sign * least - own[1]),
        piece.axes[1][1] * (sign * least - own[1]),
        0,
      ]);
      p[0] = e;
      p[1] = n;
    }
    return { p, axes: lying(motion.heading(t), 0, 0), state: 'ropes', rowing: false };
  }

  /** Where a boat lies when the ship is gone. */
  #rest(boat: Lifeboat): readonly [number, number] {
    const { boats, ship } = this.#file;
    const seed = boats.indexOf(boat);
    const [e, n] = this.#motion.place(this.#gone);
    const heading = this.#motion.heading(this.#gone);
    if (boat.washed) {
      const a = (heading - this.#side(boat) * 62) * RAD;
      return [e + Math.sin(a) * 62, n + Math.cos(a) * 62];
    }
    const along = boat.at / ship.length;
    const angle = 28 + along * 118 + 26 * (chance(seed + 5) - 0.5);
    const time = this.#gone - boat.lowered - LOWERING;
    const far = Math.min(170 + 520 * chance(seed + 31), 60 + time * 0.36);
    const a = (heading - this.#side(boat) * angle) * RAD;
    return [e + Math.sin(a) * far, n + Math.cos(a) * far];
  }

  #way(boat: Lifeboat): Way {
    const { file, harbour } = { file: this.#file, harbour: this.harbour };
    const seed = file.boats.indexOf(boat);
    const from = boat.washed ? boat.lowered + 20 : boat.lowered + LOWERING;
    const start = this.#hanging(boat, from).p;
    const rest = this.#rest(boat);
    const points: { t: number; east: number; north: number }[] = [
      { t: from, east: start[0], north: start[1] },
    ];
    const add_ = (t: number, [east, north]: readonly [number, number]) => {
      if (t > (points.at(-1)?.t ?? 0) + 30) points.push({ t, east, north });
    };
    if (!boat.washed) {
      // First of all away from the side of the ship.
      const a = (this.#motion.heading(from) - this.#side(boat) * 78) * RAD;
      add_(from + 150, [start[0] + Math.sin(a) * 24, start[1] + Math.cos(a) * 24]);
    }
    add_(this.#gone + 40, rest);
    let [e, n] = rest;
    const [ce, cn] = this.#motion.place(this.#gone);
    for (const move of file.moves) {
      if (move.to !== boat.id && move.from !== boat.id) continue;
      const other = file.boats.find(({ id }) => id === (move.to === boat.id ? move.from : move.to));
      // They meet where the one lies that waits for the other.
      const waits = other && (other.washed || (!boat.washed && arrival(other) > arrival(boat)));
      const [x, y] = other ? this.#rest(waits ? other : boat) : [ce + 18, cn - 12];
      const meet: [number, number] = waits || !other ? [x + 5 + 3 * chance(seed), y + 4] : [e, n];
      if (other?.washed && !boat.washed) meet[0] += 3;
      add_(move.t - 60, meet);
      add_(move.t + 90, meet);
      [e, n] = meet;
    }
    const there = this.arrives(boat);
    if (there === null) {
      add_(file.length, [e + 26, n - 14]);
    } else {
      // It rows for as long as the way takes, and lies beside the ship in a place of its own.
      const berth: [number, number] = [
        harbour[0] - 14 - 5 * chance(seed + 51),
        harbour[1] + 46 * (chance(seed + 71) - 0.5),
      ];
      const time = Math.hypot(berth[0] - e, berth[1] - n) / 0.62;
      add_(Math.max((points.at(-1)?.t ?? 0) + 60, there - time), [e + 9, n - 5]);
      add_(there, berth);
      add_(there + ALONGSIDE + 10, berth);
    }
    const until = there === null ? Number.POSITIVE_INFINITY : there + ALONGSIDE;
    return { from, until, east: gliding(points, 'east'), north: gliding(points, 'north') };
  }
}

/** Seconds before it left in which a boat took its people in. */
const FILLING = 420;
const arrival = (boat: Lifeboat) => boat.rescued?.t ?? Number.POSITIVE_INFINITY;

/** The seats of a boat as places in it: along, to the side and up. */
export function seat(i: number): Vec {
  const row = i % 6;
  const place = Math.floor(i / 6);
  const x = -2.9 + row * 1.16 + (chance(i + 11) - 0.5) * 0.5;
  const wide = 1.25 * (1 - (Math.abs(x) / 4.6) ** 2.6);
  const y = ((place % 6) / 5 - 0.5) * 2 * wide + (chance(i + 17) - 0.5) * 0.14;
  return [x, y, 0.62 + 0.18 * chance(i + 23)];
}
