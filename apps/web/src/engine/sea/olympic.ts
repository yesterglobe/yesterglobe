import { Mesh, type P3 } from '../mesh.ts';
import {
  BRIDGE,
  BRIDGE_END,
  counter,
  DECK,
  FORECASTLE,
  FUNNEL_LONG,
  FUNNEL_TOP,
  FUNNEL_WIDE,
  FUNNELS,
  HALF,
  HOUSE,
  HOUSE_END,
  half,
  KEEL,
  LENGTH,
  lowest,
  MAST_TOP,
  NEST,
  POOP,
  RAKE,
  RUN,
  SCREEN,
  side,
} from './lines.ts';

/** What a surface is made of. The number travels to the shader, see solids.ts. */
export const STUFF = {
  plain: 0,
  hull: 1,
  windows: 2,
  saloon: 3,
  deck: 4,
  ice: 5,
  lamp: 6,
  wound: 7,
} as const;

const WHITE: P3 = [0.6, 0.59, 0.55];
const WOOD: P3 = [0.3, 0.2, 0.115];
const BUFF: P3 = [0.6, 0.31, 0.1];
const BLACK: P3 = [0.012, 0.012, 0.014];
const STEEL: P3 = [0.2, 0.19, 0.18];
const BRONZE: P3 = [0.34, 0.2, 0.08];

/** Numbers that look like chance and are the same every time. */
export const chance = (i: number): number => {
  const x = Math.sin(i * 127.1 + 311.7) * 43_758.5453;
  return x - Math.floor(x);
};

/** Paints with a colour, a material and the light that lamps on board throw on it. */
export class Yard extends Mesh {
  with(paint: P3, stuff: number = STUFF.plain, lamps = 0): this {
    this.paint = paint;
    this.shine = stuff;
    this.limb = lamps;
    return this;
  }
  /** A box between two places from the bow, two from the middle line, and two heights. */
  house(x: [number, number], y: [number, number], z: [number, number]): this {
    return this.box([-x[1], y[0], z[0]], [-x[0], y[1], z[1]]);
  }
  /** The same on both sides. */
  pair(x: [number, number], y: [number, number], z: [number, number]): this {
    return this.house(x, y, z).house(x, [-y[1], -y[0]], z);
  }
  /** An upright pipe with the outline of an egg. */
  pipe(x: number, z: number[], long: number, wide: number, lean: number): this {
    const net: P3[][] = [];
    const foot = z[0] ?? 0;
    for (let i = 0; i <= 28; i++) {
      const a = (i / 28) * Math.PI * 2;
      net.push(
        z.map((h): P3 => [-x - (h - foot) * lean + Math.cos(a) * long, Math.sin(a) * wide, h]),
      );
    }
    return this.sheet(net, (p) => [-x - (p[2] - foot) * lean, 0, p[2]]);
  }
}

/** Places along the ship: close together where the hull bends. */
function stations(from: number, to: number): number[] {
  const out = [from];
  for (let x = from; x < to; ) {
    const near = Math.min(x, LENGTH - x);
    x += near < 14 ? 0.8 : near < 40 ? 2 : 4.5;
    if (x < to - 0.3) out.push(x);
  }
  out.push(to);
  return out;
}

const EDGES = [0, FORECASTLE, BRIDGE, BRIDGE_END, POOP, LENGTH];

/** The stretches between the steps in the outline that belong to one piece of the ship. */
function stretches(from: number, to: number): [number, number][] {
  return EDGES.slice(1).flatMap((end, i): [number, number][] => {
    const [a, b] = [Math.max(from, EDGES[i] ?? 0), Math.min(to, end)];
    return b - a > 0.1 ? [[a, b]] : [];
  });
}

function plating(yard: Yard, from: number, to: number): void {
  yard.with(BLACK, STUFF.hull, 0.05);
  for (const [a, b] of stretches(from, to)) {
    const top = side((a + b) / 2);
    const net = stations(a, b).map((x) => {
      const low = lowest(x);
      const column: [number, number][] = [];
      for (let k = 0; k < 9; k++) {
        const z = low < 0 && x / LENGTH < RUN ? low * (1 - k / 9) ** 1.4 : low;
        column.push([half(x, z), z]);
      }
      const start = Math.max(0, counter(x));
      for (let k = 0; k <= 6; k++) {
        const z = start + ((top - start) * k) / 6;
        column.push([half(x, z), z]);
      }
      return column.map(([y, z]): P3 => [-x, y, z]);
    });
    yard.sheet(net, ([x, , z]) => [x - 0.001, 0, z]);
    yard.sheet(
      net.map((column) => column.map(([x, y, z]): P3 => [x, -y, z])),
      ([x, , z]) => [x - 0.001, 0, z],
    );
  }
}

/** A deck from side to side. */
function floor(yard: Yard, from: number, to: number, z: number, inset = 0.05): void {
  const at = stations(from, to);
  for (const [i, x] of at.entries()) {
    const next = at[i + 1];
    if (next === undefined) continue;
    const [a, b] = [Math.max(0, half(x, z) - inset), Math.max(0, half(next, z) - inset)];
    yard.quad([-x, -a, z], [-x, a, z], [-next, b, z], [-next, -b, z]);
  }
}
/** A wall across the ship. */
function wall(yard: Yard, x: number, z0: number, z1: number): void {
  const y = half(x, z1) - 0.02;
  yard.plate([-x, -y, z0], [-x, y, z0], [-x, y, z1], [-x, -y, z1]);
}

const inside = (from: number, to: number) => (x: number, length: number) =>
  x >= from && x + length <= to;

/** Everything that stands on the hull between two places from the bow. */
function upperWorks(yard: Yard, from: number, to: number): void {
  const fits = inside(from, to);
  const cut = (a: number, b: number): [number, number] | null => {
    const [x, y] = [Math.max(a, from), Math.min(b, to)];
    return y - x > 0.2 ? [x, y] : null;
  };
  // The open decks.
  yard.with(WOOD, STUFF.deck, 0.1);
  for (const [a, b, z, inset] of [
    [0.8, FORECASTLE, DECK.b, 0.05],
    [FORECASTLE, BRIDGE, DECK.c, 0.05],
    [BRIDGE, HOUSE, DECK.a, 0.05],
    [HOUSE_END, BRIDGE_END, DECK.a, 0.05],
    [BRIDGE_END, POOP, DECK.c, 0.05],
    [POOP, LENGTH - 0.4, DECK.b, 0.05],
  ] as const) {
    const part = cut(a, b);
    if (part) floor(yard, part[0], part[1], z, inset);
  }
  yard.with(WHITE, STUFF.windows, 0.5);
  for (const [x, z0, z1] of [
    [FORECASTLE, DECK.c, DECK.b],
    [BRIDGE, DECK.c, DECK.a],
    [BRIDGE_END, DECK.c, DECK.a],
    [POOP, DECK.c, DECK.b],
  ] as const)
    if (fits(x, 0)) wall(yard, x, z0, z1);

  // The boat deck, and below it the promenade: closed in front, open behind.
  const roof = cut(HOUSE, HOUSE_END);
  if (roof) {
    const [a, b] = roof;
    yard.with(WOOD, STUFF.deck, 0.24);
    floor(yard, a, b, DECK.boat);
    const at = stations(a, b);
    const closed = HOUSE + SCREEN;
    for (const sign of [1, -1])
      for (const [i, x] of at.entries()) {
        const next = at[i + 1];
        if (next === undefined) continue;
        const edge = (p: number, z: number): P3 => [-p, sign * half(p, DECK.a), z];
        const strip = (z0: number, z1: number) =>
          yard.plate(edge(x, z0), edge(next, z0), edge(next, z1), edge(x, z1));
        yard.with(WHITE, STUFF.plain, 0.16);
        strip(DECK.boat - 0.35, DECK.boat + 0.12);
        if (x < closed) {
          yard.with(WHITE, STUFF.windows, 0.2);
          strip(DECK.a, DECK.boat - 0.35);
        } else {
          strip(DECK.a, DECK.a + 1.1);
        }
      }
    // The lit walls of the saloons behind the open promenade.
    const open = cut(closed, HOUSE_END - 1.5);
    if (open) {
      yard.with(WHITE, STUFF.saloon, 0.85);
      yard.pair([open[0], open[1]], [HALF - 5.4, HALF - 5.2], [DECK.a, DECK.boat - 0.2]);
      yard.with(WHITE, STUFF.plain, 0.5);
      for (let x = open[0] + 1; x < open[1]; x += 3.1)
        yard.pair([x, x + 0.14], [half(x, DECK.a) - 0.16, half(x, DECK.a)], [DECK.a, DECK.boat]);
    }
    yard.with(WHITE, STUFF.windows, 0.3);
    if (fits(HOUSE, 0)) wall(yard, HOUSE, DECK.a, DECK.boat);
    if (fits(HOUSE_END, 0)) wall(yard, HOUSE_END, DECK.a, DECK.boat);
  }

  // Houses on the boat deck, from the bridge to the second-class entrance.
  const base = DECK.boat;
  yard.with(WHITE, STUFF.windows, 0.42);
  for (const [a, b, wide, high] of [
    [59.6, 63, 5.6, 2.7],
    [63, 96, 6.6, 2.7],
    [98.5, 118, 8.2, 2.7],
    [120, 134, 7.8, 1.1],
    [141, 153, 6.2, 2.7],
    [158, 172, 6.6, 2.7],
    [179, 192.5, 6.2, 2.7],
    [196.5, 205, 5.2, 2.7],
  ] as const) {
    const part = cut(a, b);
    if (part) yard.house(part, [-wide, wide], [base, base + high]);
  }
  yard.with(WHITE, STUFF.plain, 0.3);
  for (const [a, b, wide, z] of [
    [59.2, 96.4, 7, base + 2.7],
    [98.2, 118.4, 8.6, base + 2.7],
    [126, 129, 2.2, base + 3.2],
  ] as const) {
    const part = cut(a, b);
    if (part) yard.house(part, [-wide, wide], [z, z + 0.18]);
  }
  // The bridge reaches from side to side, with a cab at each end.
  if (fits(58, 4)) {
    const y = half(59, DECK.a);
    yard.with(WHITE, STUFF.plain, 0.12).house([58.2, 58.35], [-y, y], [base, base + 1.25]);
    yard.pair([58.2, 60.4], [y - 2.4, y - 0.1], [base + 2.3, base + 2.5]);
    yard.with(WHITE, STUFF.windows, 0.1).pair([58.3, 60.3], [y - 2.3, y - 0.2], [base, base + 2.3]);
  }

  // Ventilators around the funnels.
  yard.with(WHITE, STUFF.plain, 0.25);
  for (let i = 0; i < 46; i++) {
    const x = 66 + chance(i) * 138;
    const y = (chance(i + 60) > 0.5 ? 1 : -1) * (2.5 + chance(i + 120) * 3.6);
    if (!fits(x - 1, 2) || FUNNELS.some((f) => Math.abs(f - x) < 4.6 && Math.abs(y) < 4)) continue;
    const high = base + 2.7 + 0.8 + chance(i + 180) * 1.9;
    const r = 0.28 + chance(i + 240) * 0.35;
    yard.tube([-x, y, base], [-x, y, high], r, r, 9, false);
    yard.tube([-x - 0.2, y, high], [-x + r * 1.7, y, high + r * 0.9], r * 1.1, r * 1.7, 9, true);
  }

  // Davits: one pair of arms for every boat.
  yard.with(WHITE, STUFF.plain, 0.18);
  for (const boat of [215, 250, 284, 318, 560, 594, 628, 662].map((ft) => ft * 0.3048))
    for (const x of [boat - 3.9, boat + 3.9]) {
      if (!fits(x - 0.5, 1)) continue;
      for (const sign of [1, -1]) {
        const y = sign * (half(x, DECK.a) - 0.5);
        yard.tube([-x, y - sign * 0.5, base], [-x, y, base + 2], 0.13, 0.12, 6, false);
        yard.tube([-x, y, base + 2], [-x, y + sign * 0.35, base + 3.5], 0.12, 0.08, 6, false);
      }
    }

  // Masts, the crow's nest, cranes, hatches.
  const mast = (x: number, foot: number, nest: boolean) => {
    if (!fits(x - 0.5, 1)) return;
    yard.with(BUFF, STUFF.plain, 0.05);
    const lean = (z: number) => -x - (z - foot) * 0.09;
    yard.tube([lean(foot), 0, foot], [lean(MAST_TOP), 0, MAST_TOP], 0.42, 0.12, 10, true);
    if (nest) {
      yard.with(WHITE, STUFF.plain, 0.02);
      yard.tube(
        [lean(NEST) + 0.35, 0, NEST - 0.4],
        [lean(NEST) + 0.35, 0, NEST + 0.9],
        0.75,
        0.75,
        10,
        true,
      );
    }
  };
  mast(FORECASTLE + 0.6, DECK.b, true);
  mast(HOUSE_END + 1.2, DECK.a, false);
  for (const [x, y, z] of [
    [FORECASTLE + 6, 7.5, DECK.c],
    [BRIDGE_END + 5, 7.5, DECK.c],
    [BRIDGE_END - 2, 6.5, DECK.a],
    [POOP + 5, 6.5, DECK.b],
  ] as const) {
    if (!fits(x - 5, 10)) continue;
    yard.with(STEEL, STUFF.plain, 0.12);
    for (const sign of [1, -1]) {
      yard.tube([-x, sign * y, z], [-x, sign * y, z + 3.4], 0.45, 0.35, 8, true);
      yard.tube([-x, sign * y, z + 3], [-x - 7, sign * (y - 1.5), z + 5.4], 0.16, 0.08, 6, true);
    }
  }
  yard.with(WOOD, STUFF.plain, 0.1);
  for (const [a, b, y, z] of [
    [20, 24, 2.2, DECK.b],
    [44, 50, 2.8, DECK.c],
    [219, 225, 2.8, DECK.c],
    [232, 236, 2.4, DECK.b],
  ] as const)
    if (fits(a, b - a)) yard.house([a, b], [-y, y], [z, z + 0.9]);

  // The docking bridge and the flagstaff at the stern, winches at the bow.
  if (to > LENGTH - 1) {
    yard.with(WHITE, STUFF.plain, 0.14);
    const y = half(246, DECK.b) - 0.3;
    yard.house([245, 247.4], [-y, y], [DECK.b + 2.5, DECK.b + 2.7]);
    for (const p of [-y + 0.3, -4, 4, y - 0.3])
      yard.house([246, 246.2], [p - 0.1, p + 0.1], [DECK.b, DECK.b + 2.5]);
    yard.with(WHITE, STUFF.windows, 0.2).house([238, 243], [-4, 4], [DECK.b, DECK.b + 2.3]);
    yard.with(WHITE, STUFF.plain, 0.05);
    yard.tube([-LENGTH + 1, 0, DECK.b], [-LENGTH - 1.6, 0, DECK.b + 9], 0.12, 0.06, 6, true);
    yard.with([1, 0.86, 0.6], STUFF.lamp, 0).ball([-LENGTH + 0.6, 0, DECK.b + 1.3], 0.2, 6);
  }
  if (from === 0) {
    yard.with(STEEL, STUFF.plain, 0.06);
    for (const [x, y] of [
      [13, 2.4],
      [17, 3],
      [28, 4],
    ] as const) {
      yard.tube([-x, y, DECK.b], [-x, y, DECK.b + 1.1], 0.7, 0.55, 10, true);
      yard.tube([-x, -y, DECK.b], [-x, -y, DECK.b + 1.1], 0.7, 0.55, 10, true);
    }
  }
}

/** Rudder and propellers, which nobody sees until the stern rises. */
function sternGear(yard: Yard): void {
  const post = RUN * LENGTH;
  yard.with([0.16, 0.03, 0.02], STUFF.plain, 0);
  yard.plate(
    [-post + 0.4, 0, KEEL],
    [-post - 4.6, 0, KEEL + 0.8],
    [-post - 4.4, 0, -1],
    [-post + 0.4, 0, 0],
  );
  const screw = (x: number, y: number, z: number, r: number, blades: number) => {
    yard.with(BRONZE, STUFF.plain, 0).tube([-x + 1.4, y, z], [-x - 0.9, y, z], 0.75, 0.3, 12, true);
    for (let i = 0; i < blades; i++) {
      const a = (i / blades) * Math.PI * 2 + 0.4;
      const at = (l: number, turn: number, dx: number): P3 => [
        -x + dx,
        y + Math.cos(a + turn) * l,
        z + Math.sin(a + turn) * l,
      ];
      yard.plate(
        at(0.5, -0.5, 0.5),
        at(r * 0.75, -0.3, 0.7),
        at(r, 0.05, 0),
        at(r * 0.7, 0.32, -0.6),
      );
      yard.plate(at(0.5, -0.5, 0.5), at(r * 0.7, 0.32, -0.6), at(0.5, 0.6, -0.5), at(0.5, 0, 0));
    }
  };
  screw(post - 5.4, 0, -6.4, 2.5, 4);
  for (const y of [5.6, -5.6]) {
    screw(post - 13, y, -6.6, 3.5, 3);
    yard.with([0.16, 0.03, 0.02], STUFF.plain, 0);
    yard.tube([-post + 34, y * 0.86, -6.2], [-post + 14.6, y, -6.6], 2.2, 0.8, 12, false);
  }
}

/** Where the ship broke: torn plates and the edges of the decks. */
function wound(yard: Yard, x: number, way: 1 | -1): void {
  const rows = 12;
  const columns = 14;
  const net: P3[][] = [];
  for (let i = 0; i <= rows; i++) {
    const z = KEEL + ((DECK.a - KEEL) * i) / rows;
    const y = half(x, z);
    net.push(
      Array.from({ length: columns + 1 }, (_, k): P3 => {
        const rim = i === 0 || i === rows || k === 0 || k === columns;
        const deep = rim ? chance(i * 31 + k * 7) * 3.6 - 1.4 : -1 - chance(i * 31 + k * 7) * 6;
        return [-x - way * deep, y * ((2 * k) / columns - 1), z];
      }),
    );
  }
  yard.with([0.05, 0.038, 0.03], STUFF.wound, 0).sheet(net, () => [-x + way * 30, 0, 0]);
}

/** One piece of the ship, from the bow. `torn` says at which end it broke. */
export function hullOf(from: number, to: number): number[] {
  const yard = new Yard();
  plating(yard, from, to);
  upperWorks(yard, from, to);
  if (from > 0) wound(yard, from, -1);
  if (to < LENGTH) wound(yard, to, 1);
  if (to >= LENGTH) sternGear(yard);
  return yard.data;
}

/** A funnel that stands at the place 0. */
export function funnel(): number[] {
  const yard = new Yard();
  const foot = DECK.boat + 2.4;
  const band = FUNNEL_TOP - 5.6;
  const back = (z: number) => (z - foot) * RAKE;
  const rings = Array.from({ length: 7 }, (_, i) => foot + ((band - foot) * i) / 6);
  yard.with(BUFF, STUFF.plain, 0.5).pipe(0, rings, FUNNEL_LONG, FUNNEL_WIDE, RAKE);
  yard
    .with(BLACK, STUFF.plain, 0.02)
    .pipe(back(band), [band, FUNNEL_TOP], FUNNEL_LONG, FUNNEL_WIDE, RAKE);
  yard
    .with([0.004, 0.004, 0.004], STUFF.plain, 0)
    .pipe(back(band), [band, FUNNEL_TOP], FUNNEL_LONG - 0.3, FUNNEL_WIDE - 0.3, RAKE);
  const top = -back(FUNNEL_TOP - 1);
  yard.tube(
    [top, 0, FUNNEL_TOP - 1],
    [top, 0, FUNNEL_TOP - 1.1],
    FUNNEL_WIDE,
    FUNNEL_WIDE,
    16,
    true,
  );
  // Steam pipes in front of it and behind.
  yard.with(BUFF, STUFF.plain, 0.12);
  for (const x of [FUNNEL_LONG + 0.35, -FUNNEL_LONG - 0.35])
    yard.tube(
      [x, 0, foot],
      [x - back(FUNNEL_TOP - 1.5), 0, FUNNEL_TOP - 1.5],
      0.22,
      0.22,
      7,
      false,
    );
  return yard.data;
}
