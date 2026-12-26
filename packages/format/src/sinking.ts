import type { Instant } from '@atlas/chronology';
import { z } from 'zod';
import {
  claim,
  type I18nText,
  type LonLat,
  Position,
  quantity,
  Slug,
  Span,
  Text,
} from './primitives.ts';

/**
 * `x-sinking`, an experiment: the last hours of a ship, told by the clock on board. It is checked
 * like every component, but it can still change. See docs/adr/0018-a-sinking-by-the-ships-clock.md.
 */

/** Sources give the time on board, so the record does too. */
export const ShipTime = z
  .string()
  .regex(/^(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/, 'expected the time on board, e.g. 23:40')
  .describe(
    'What a clock on board showed: "23:40", "0:45" or "2:18:30". After midnight it goes on.',
  );

const Length = quantity('ft|m', '852.5 ft');
const Speed = quantity('kn', '22 kn');
const degrees = (low: number, high: number) => z.number().min(low).max(high);

/** How the hull lies in the water. Between two moments it changes evenly. */
const attitude = z.strictObject({
  t: ShipTime,
  trim: degrees(-90, 100).describe('Degrees by which the bow points down.'),
  list: degrees(-180, 180).describe('Degrees to starboard. To port they are negative.'),
  sunk: Length.optional().describe('How far the whole hull has gone down as well.'),
  ...claim,
});

export const BOATS = ['lifeboat', 'cutter', 'collapsible'] as const;
export type BoatKind = (typeof BOATS)[number];

const boat = z.strictObject({
  id: Slug.describe('Its number or letter, e.g. "7" or "c".'),
  kind: z.enum(BOATS),
  side: z.enum(['starboard', 'port']),
  at: Length.describe('From the bow to its middle, as long as it hangs on board.'),
  seats: z.int().positive(),
  lowered: ShipTime.describe('When it left the deck, by the study that the record follows.'),
  washed: z.literal(true).optional().describe('Nobody lowered it, the water took it off the deck.'),
  people: z.int().nonnegative().describe('How many were in it then.'),
  reported: z
    .strictObject({ t: ShipTime.optional(), people: z.int().positive().optional(), ...claim })
    .optional()
    .describe('What the inquiry after the disaster wrote down.'),
  rescued: z
    .strictObject({ t: ShipTime.optional(), people: z.int().nonnegative(), ...claim })
    .optional()
    .describe('When it reached the ship that came to help, and with how many.'),
  text: Text.describe('What is known about it, in two or three sentences.'),
  ...claim,
});

/** The parts of the story. They tell the camera what there is to see. */
export const HOURS = [
  'voyage',
  'collision',
  'waiting',
  'boats',
  'last-boats',
  'end',
  'adrift',
  'rescue',
] as const;
export type Hour = (typeof HOURS)[number];

export const HULLS = ['olympic', 'carpathia'] as const;
export type HullForm = (typeof HULLS)[number];

export const Sinking = z.strictObject({
  time: Span,
  clock: z.strictObject({
    zone: z
      .string()
      .regex(/^[+-]\d\d:\d\d$/, 'expected an offset, e.g. -02:58')
      .describe('How far the clocks on board were ahead of Greenwich.'),
    name: Text,
    ...claim,
  }),
  from: ShipTime.describe('The first moment that is shown.'),
  at: Position.describe('Where the ship lay still.'),
  ship: z.strictObject({
    name: Text,
    form: z.enum(HULLS).describe('What the hull looks like.'),
    length: Length,
    breadth: Length,
    draught: Length,
    pivot: Length.describe('From the bow to the line around which the hull tilted.'),
    ...claim,
  }),
  course: z
    .array(
      z.strictObject({
        t: ShipTime,
        heading: degrees(0, 360).describe('Degrees from north to east.'),
        speed: Speed,
        ...claim,
      }),
    )
    .min(1),
  iceberg: z.strictObject({
    t: ShipTime,
    side: z.enum(['starboard', 'port']),
    at: Length.describe('From the bow to the first damage.'),
    high: Length,
    ...claim,
  }),
  attitude: z.array(attitude).min(2),
  broken: z
    .strictObject({
      t: ShipTime,
      at: Length.describe('From the bow to the break.'),
      bow: z.array(attitude).min(2),
      stern: z.array(attitude).min(2),
      ...claim,
    })
    .optional(),
  funnels: z
    .array(z.strictObject({ funnel: z.int().positive(), falls: ShipTime, ...claim }))
    .default([])
    .describe('Funnels that fell while people could still see it. The first one is at the bow.'),
  lights: z.strictObject({ out: ShipTime, ...claim }),
  steam: z
    .strictObject({ from: ShipTime, until: ShipTime, ...claim })
    .optional()
    .describe('When steam blew off through the pipes at the funnels.'),
  rockets: z
    .strictObject({ from: ShipTime, until: ShipTime, count: z.int().positive(), ...claim })
    .optional(),
  people: z.strictObject({
    aboard: z.int().positive(),
    saved: z.int().nonnegative(),
    died: z.int().nonnegative(),
    ...claim,
  }),
  cries: z
    .strictObject({ until: ShipTime, ...claim })
    .optional()
    .describe('How long those in the boats heard people in the water.'),
  boats: z.array(boat).min(1),
  moves: z
    .array(
      z.strictObject({
        t: ShipTime,
        from: Slug.optional().describe(
          'The boat that they left. Without it they were in the water.',
        ),
        to: Slug,
        people: z.int().positive(),
        ...claim,
      }),
    )
    .default([])
    .describe('People who were taken out of the water or changed boats.'),
  rescue: z
    .strictObject({
      name: Text,
      form: z.enum(HULLS),
      length: Length,
      breadth: Length,
      t: ShipTime.describe('When it stopped among the boats.'),
      from: degrees(0, 360).describe('The direction it came from.'),
      flare: ShipTime.optional().describe(
        'When it was first seen from the boats, or seen by them.',
      ),
      ...claim,
    })
    .optional(),
  phases: z.array(z.strictObject({ t: ShipTime, what: z.enum(HOURS), name: Text })).min(1),
  log: z
    .array(z.strictObject({ t: ShipTime, text: Text, ...claim }))
    .default([])
    .describe('What happened, apart from the boats.'),
});
export type Sinking = z.infer<typeof Sinking>;

export interface Attitude {
  t: number;
  trim: number;
  list: number;
  sunk: number;
}
export interface Lifeboat {
  id: string;
  kind: BoatKind;
  side: 'starboard' | 'port';
  at: number;
  seats: number;
  lowered: number;
  washed: boolean;
  people: number;
  reported: { t: number | null; people: number | null } | null;
  rescued: { t: number | null; people: number } | null;
  text: I18nText;
}

/** What the compiler makes of it for the browser: metres, degrees and seconds since the start. */
export interface SinkingFile {
  record: string;
  start: Instant;
  end: Instant;
  zero: Instant;
  /** Seconds from the first to the last moment. */
  length: number;
  clock: { minutes: number; name: I18nText };
  at: LonLat;
  ship: {
    name: I18nText;
    form: HullForm;
    length: number;
    breadth: number;
    draught: number;
    pivot: number;
  };
  /** Metres per second. */
  course: { t: number; heading: number; speed: number }[];
  iceberg: { t: number; side: 'starboard' | 'port'; at: number; high: number };
  attitude: Attitude[];
  broken: { t: number; at: number; bow: Attitude[]; stern: Attitude[] } | null;
  funnels: { funnel: number; falls: number }[];
  lights: number;
  steam: [from: number, until: number] | null;
  rockets: number[];
  people: { aboard: number; saved: number; died: number };
  cries: number | null;
  boats: Lifeboat[];
  /** `from` is null for people who were in the water. */
  moves: { t: number; from: string | null; to: string; people: number }[];
  rescue: {
    name: I18nText;
    form: HullForm;
    length: number;
    breadth: number;
    t: number;
    from: number;
    flare: number | null;
  } | null;
  phases: { t: number; what: Hour; name: I18nText }[];
  log: { t: number; text: I18nText }[];
}
