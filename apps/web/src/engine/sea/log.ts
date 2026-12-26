import type { I18nText, Lifeboat, SinkingFile } from '@atlas/format';

/** Something that happened: a sentence of its own, or a boat that left. */
export interface Entry {
  t: number;
  text: I18nText;
  boat: Lifeboat | null;
}

/** What is written in the log, and between it every boat in the minute in which it left. */
export function entries({ log, boats }: Pick<SinkingFile, 'log' | 'boats'>): Entry[] {
  return [
    ...log.map(({ t, text }) => ({ t, text, boat: null })),
    ...boats.map((boat) => ({ t: boat.lowered, text: boat.text, boat })),
  ].sort((a, b) => a.t - b.t);
}

/** What a clock on board shows, "0:45" or "0:45:10". */
export function clockOf(
  { zero, clock }: Pick<SinkingFile, 'zero' | 'clock'>,
  t: number,
  seconds = false,
): string {
  const day = zero + clock.minutes / 1440;
  // The clocks tell full seconds, and sums of fractions may end just before one.
  const passed = Math.floor((((day % 1) + 1) % 1) * 86_400 + 0.5) + Math.floor(t + 1e-3);
  const s = passed % 86_400;
  const two = (n: number) => String(n).padStart(2, '0');
  const clocked = `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}`;
  return seconds ? `${clocked}:${two(s % 60)}` : clocked;
}

export interface Count {
  /** Not in a boat. Until the ship is gone that means on board. */
  aboard: number;
  /** In boats that have left. */
  away: number;
  /** Seats that nobody took in the boats that have left. */
  empty: number;
}

/** How many had left the ship at a moment. */
export function count(
  { boats, moves, people, phases }: Pick<SinkingFile, 'boats' | 'moves' | 'people' | 'phases'>,
  t: number,
): Count {
  const sunk = t >= (phases.find(({ what }) => what === 'adrift')?.t ?? Number.POSITIVE_INFINITY);
  let [away, empty] = [0, 0];
  for (const boat of boats) {
    // The last two were washed off the deck: people reached them from the water.
    if (boat.lowered > t || (boat.washed && !sunk)) continue;
    away += boat.people;
    if (!boat.washed) empty += Math.max(0, boat.seats - boat.people);
  }
  // Out of the water into a boat. From boat to boat the sum stays the same.
  for (const move of moves) if (move.from === null && move.t <= t) away += move.people;
  return { aboard: people.aboard - away, away, empty };
}
