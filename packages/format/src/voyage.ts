import type { Instant } from '@atlas/chronology';
import { z } from 'zod';
import { claim, Position, Slug, Span, Text } from './primitives.ts';

/**
 * `x-voyage`, an experiment: a journey that leaves the map, because the map ends where the sky
 * begins. It is checked like every component, but it can still change. See
 * docs/adr/0017-a-voyage-leaves-the-map.md.
 */

/** Hours, minutes and seconds since the start, as the crew and the control room counted them. */
export const MissionTime = z
  .string()
  .regex(/^\d{1,3}:[0-5]\d:[0-5]\d(?:\.\d+)?$/, 'expected hours:minutes:seconds')
  .describe('Time since the start, e.g. "102:45:40".');

/** With its unit, so that everybody can compare it with the source. */
const quantity = (units: string, example: string) =>
  z
    .string()
    .regex(new RegExp(`^-?\\d+(?:\\.\\d+)? (?:${units})$`), `expected a number and a unit`)
    .describe(`As the source has it, e.g. "${example}".`);
const Length = quantity('km|m|nmi|ft', '62.9 nmi');
const Speed = quantity('km/s|m/s|ft/s', '5333.8 ft/s');

const point = z.strictObject({
  t: MissionTime,
  around: z.enum(['earth', 'moon']).optional().describe('What it is measured from.'),
  at: Position.optional().describe('The place straight below.'),
  latitude: z
    .literal('geocentric')
    .optional()
    .describe('Where the source measures the latitude from the middle of the Earth.'),
  altitude: Length.optional(),
  range: Length.optional().describe('Instead of `at`: how far it still is to the landing site.'),
  speed: Speed.optional().describe('Against the stars, not against the ground.'),
  climb: z.number().min(-90).max(90).optional().describe('Degrees above the horizon.'),
  heading: z.number().min(-180).max(360).optional().describe('Degrees from north to east.'),
  tilt: z
    .number()
    .min(0)
    .max(180)
    .optional()
    .describe('Degrees between straight up and the way in which its roof points.'),
  north: z
    .literal('sky')
    .optional()
    .describe('Where the source measures the heading from the north of the sky, not of the body.'),
  landed: z.literal(true).optional().describe('Stands at the landing site.'),
  beside: Slug.optional().describe('Joined to another craft, or right next to it.'),
  next: z
    .enum(['coast', 'thrust'])
    .default('coast')
    .describe('What comes after: free fall, or a path that an engine bends.'),
  ...claim,
});
export type VoyagePoint = z.infer<typeof point>;

/** The parts of a voyage. They tell the camera what there is to see. */
export const PHASES = [
  'launch',
  'orbit',
  'depart',
  'coast',
  'apart',
  'descent',
  'ground',
  'walk',
  'ascent',
  'meet',
  'entry',
] as const;

/** What a craft looks like. Rockets lose their stages on the way. */
export const FORMS = [
  'rocket',
  'rocket-second',
  'rocket-third',
  'ship',
  'capsule',
  'capsule-chutes',
  'lander',
  'lander-top',
] as const;
export type Form = (typeof FORMS)[number];

export const Voyage = z.strictObject({
  time: Span,
  zero: z.iso.datetime().describe('The second at which the count begins.'),
  sky: z
    .string()
    .describe('File in the folder of the dataset: where Moon and Sun stood, hour by hour.'),
  pictures: z
    .strictObject({
      earth: z.string(),
      moon: z.string(),
      relief: z.string(),
      site: z.string(),
      coast: z
        .strictObject({ file: z.string(), at: Position, half: z.number().positive() })
        .optional()
        .describe('How far the coast is, around the place of the launch. Land is bright.'),
    })
    .describe('Files in the folder of the dataset. `site` lists pictures from wide to close.'),
  site: z.strictObject({
    name: Text,
    at: Position,
    radius: Length.describe('From the middle of the Moon.'),
    facing: z.number().describe('Where the door of the lander looks, in degrees from the north.'),
    ...claim,
  }),
  crafts: z
    .array(
      z.strictObject({
        id: Slug,
        name: Text,
        crew: Text,
        forms: z
          .array(z.strictObject({ t: MissionTime, form: z.enum(FORMS) }))
          .min(1)
          .describe('What it looks like, and from when.'),
        path: z.array(point).min(2),
        ...claim,
      }),
    )
    .min(1),
  phases: z
    .array(z.strictObject({ t: MissionTime, what: z.enum(PHASES), follow: Slug, name: Text }))
    .min(1),
  log: z
    .array(z.strictObject({ t: MissionTime, text: Text, ...claim }))
    .default([])
    .describe('What happened, to the second.'),
  things: z
    .array(
      z.strictObject({
        name: Text,
        at: z.tuple([z.number(), z.number()]).describe('Metres east and north of the lander.'),
        t: MissionTime.describe('When it was put there.'),
        what: z.enum(['flag', 'camera', 'instrument', 'reflector', 'crater', 'sheet', 'stage']),
        until: MissionTime.optional(),
        ...claim,
      }),
    )
    .default([]),
  walks: z
    .array(
      z.strictObject({
        who: Text,
        path: z
          .array(z.strictObject({ t: MissionTime, at: z.tuple([z.number(), z.number()]) }))
          .min(2),
        ...claim,
      }),
    )
    .default([])
    .describe('Where somebody was, in metres east and north of the lander.'),
});
export type Voyage = z.infer<typeof Voyage>;
export type Phase = (typeof PHASES)[number];

/** Where Moon and Sun stand, seen from the Earth. Kilometres, axes of the sky (ICRF). */
export const Sky = z.strictObject({
  from: z.iso.datetime(),
  /** Seconds between two rows. */
  step: z.number().positive(),
  rows: z
    .array(
      z.strictObject({
        moon: z.array(z.number()).length(6).describe('x, y, z and its speed per second.'),
        sun: z.array(z.number()).length(3),
        faces: z
          .array(z.number())
          .length(4)
          .describe('Longitude and latitude on the Moon below the Earth, then below the Sun.'),
      }),
    )
    .min(2),
});
export type Sky = z.infer<typeof Sky>;

/** The list of pictures of the landing site. */
export const SitePictures = z
  .array(
    z.strictObject({
      file: z.string(),
      half: z.number().positive().describe('Kilometres from the middle to the edge.'),
    }),
  )
  .min(1);

/** A stretch of a path without a jump. Times are seconds since the start of the voyage. */
export interface Leg {
  /** Kilometres from the middle of the Earth with the axes of the sky, or fixed to the Moon. */
  frame: 'sky' | 'moon';
  t: number[];
  /** Three numbers for each time. */
  p: number[];
  v: number[];
  /** Degrees between straight up and its roof, where that is known. */
  tilt?: number[];
  /** The craft it is joined to. */
  beside?: string;
}

/** What the compiler makes of a voyage for the browser. */
export interface VoyageFile {
  record: string;
  start: Instant;
  end: Instant;
  zero: Instant;
  voyage: Omit<Voyage, 'crafts'>;
  crafts: {
    id: string;
    name: Voyage['site']['name'];
    crew: Voyage['site']['name'];
    forms: Voyage['crafts'][number]['forms'];
    legs: Leg[];
  }[];
  /** Kilometres. */
  radius: number;
  /** The landing site: from the middle of the Moon, and which way is east and north. */
  site: { p: number[]; east: number[]; north: number[] };
  sky: {
    from: number;
    step: number;
    moon: number[][];
    sun: number[][];
    /** The axes of the Moon in the sky, one after the other. */
    axes: number[][];
  };
  /** The axes of the Earth at the start, and its turn per second in radians. */
  earth: { axes: number[]; spin: number };
  pictures: {
    earth: string;
    moon: string;
    relief: string;
    site: { url: string; half: number }[];
    /** Up, east and north at its middle, fixed to the Earth. */
    coast?: { url: string; half: number; axes: number[][] };
  };
}
