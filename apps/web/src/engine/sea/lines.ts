/**
 * The shape of the Titanic in metres. What the British inquiry of 1912 measured is taken from its
 * report ("Description of the ship"): the decks above the water, their lengths, the wells, the
 * bulkheads over which the funnels stand. The curves between are drawn after photographs.
 */
const FT = 0.3048;

export const LENGTH = 852.5 * FT;
export const HALF = (92.5 / 2) * FT;
export const KEEL = -34.58 * FT;

/** Heights of the decks above the water amidships. */
export const DECK = {
  boat: 58 * FT,
  a: 48.5 * FT,
  b: 39.5 * FT,
  c: 30.5 * FT,
  d: 20 * FT,
  e: 11 * FT,
  f: 2.5 * FT,
} as const;

/** Where the decks begin and end, from the bow. */
export const FORECASTLE = 125 * FT;
export const BRIDGE = 175 * FT;
export const HOUSE = 190 * FT;
export const HOUSE_END = 690 * FT;
export const BRIDGE_END = 705 * FT;
export const POOP = (852.5 - 105) * FT;
/** The front of the promenade on A deck was closed with windows over this length. */
export const SCREEN = 192 * FT;

/** Over the bulkheads between the boiler rooms 6 and 5, 4 and 3, 2 and 1, and over the turbine. */
export const FUNNELS = [247, 361, 478, 610].map((x) => x * FT);
export const FUNNEL_TOP = (175 - 34.58) * FT;
export const FUNNEL_LONG = (24.5 / 2) * FT;
export const FUNNEL_WIDE = (19 / 2) * FT;
/** The funnels and masts lean back. */
export const RAKE = 0.16;
export const NEST = 95 * FT;
export const MAST_TOP = 205 * FT;

/** The decks rise towards bow and stern: 13 and 5 feet, as on the decks D, E and F. */
const RISE = { bow: 13 * FT, stern: 5 * FT };
export function sheer(fromBow: number): number {
  const s = fromBow / LENGTH;
  if (s < 0.45) return RISE.bow * ((0.45 - s) / 0.45) ** 2;
  return s > 0.55 ? RISE.stern * ((s - 0.55) / 0.45) ** 2 : 0;
}

const clamp = (x: number) => Math.max(0, Math.min(1, x));
const mix = (a: number, b: number, s: number) => a + (b - a) * s;
/** Behind this the hull no longer reaches the water. */
export const RUN = 0.955;

/** Half of the breadth, at a place from the bow and a height above the water. */
export function half(fromBow: number, z: number): number {
  const deep = clamp(z / KEEL);
  // The stem is nearly upright and turns into the keel with a curve.
  const s = (fromBow - 0.4 - 6 * deep ** 3) / LENGTH;
  if (s <= 0) return 0;
  const water =
    s < 0.34
      ? Math.sin((s / 0.34) * (Math.PI / 2)) ** 1.2
      : s > 0.66
        ? Math.sin(clamp((RUN - s) / (RUN - 0.66)) * (Math.PI / 2)) ** 0.85
        : 1;
  if (z < 0) {
    // Amidships nearly a box, towards the ends a wedge.
    const full = clamp(Math.min(s / 0.34, (RUN - s) / (RUN - 0.66)));
    return HALF * water * (1 - deep ** (1.5 + 6 * full)) ** (1 / (1 + 1.4 * full));
  }
  const deck =
    s < 0.29
      ? 1 - (1 - s / 0.29) ** 2.1
      : s > 0.76
        ? (1 - 0.4 * ((s - 0.76) / 0.2) ** 2) * Math.sqrt(1 - clamp((s - 0.95) / 0.0505) ** 2.6)
        : 1;
  const under = counter(fromBow);
  const above = clamp((z - under) / (DECK.c - under));
  return HALF * mix(s > RUN ? 0 : water, deck, above ** (s > 0.8 ? 0.7 : 1.1));
}

/** The lowest point of the hull: the keel, and behind the rudder the overhanging stern. */
export function counter(fromBow: number): number {
  const s = (fromBow / LENGTH - RUN) / (1 - RUN);
  return s > 0 ? -0.6 + 7 * s ** 1.3 : 0;
}
export const lowest = (fromBow: number): number =>
  fromBow / LENGTH > RUN ? counter(fromBow) : KEEL;

/** Up to where the plating of the sides reaches. */
export function side(fromBow: number): number {
  if (fromBow < FORECASTLE || fromBow > POOP) return DECK.b + 0.9;
  return fromBow > BRIDGE && fromBow < BRIDGE_END ? DECK.a : DECK.c + 1.1;
}
