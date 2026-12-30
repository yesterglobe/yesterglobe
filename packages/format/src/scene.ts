import type { Instant } from '@atlas/chronology';
import { z } from 'zod';
import {
  claim,
  DateText,
  fileIn,
  type I18nText,
  type LonLat,
  Position,
  Slug,
  Span,
  Text,
} from './primitives.ts';

/**
 * `x-scene`, an experiment: a place seen from close by, for moments that were decided in streets
 * and not between countries. It is checked like every component, but it can still change. See
 * docs/adr/0016-scenes-seen-from-close-by.md.
 */

/** What can lie on the ground of a scene, from below to above. */
export const GROUND = [
  'water',
  'garden',
  'burnt',
  'street',
  'strip',
  'inner-wall',
  'wall',
  'city-wall',
  'bridge',
  'block',
] as const;

/** People at one place, counted by someone who was there. */
const crowd = z.strictObject({
  t: DateText,
  people: z.int().positive().describe('With a range in the source, the middle of it.'),
  ...claim,
});

/** A point in a cut through the ground. */
const point = z
  .tuple([z.number(), z.number().min(0)])
  .describe('To the right from the middle of the well, and down from the street.');

const outbreak = z.strictObject({
  houses: fileIn('json').describe('Where people fell ill and later died, see `OutbreakHouses`.'),
  streets: fileIn('json').describe('How many fell ill on which day, see `OutbreakStreets`.'),
  sources: claim.sources,
  note: claim.note,
  wells: z
    .array(
      z.strictObject({
        id: Slug,
        name: Text,
        at: Position,
        /** The well that the story is about. */
        suspect: z.boolean().default(false),
        closed: z.strictObject({ t: DateText, ...claim }).optional(),
        ...claim,
      }),
    )
    .min(1)
    .describe('Where people of the quarter fetched their water.'),
  border: z
    .strictObject({ line: z.array(Position).min(3), ...claim })
    .optional()
    .describe('Where another well was as near, as somebody measured it back then. A closed line.'),
  clues: z
    .array(
      z.strictObject({
        id: Slug,
        name: Text,
        at: Position,
        short: Text.describe('A few words for the list.'),
        text: Text,
        ...claim,
      }),
    )
    .default([])
    .describe('Places that told something about the cause.'),
  section: z
    .strictObject({
      unit: z
        .enum(['m', 'ft'])
        .describe('Of all its numbers, so that they are those of the source.'),
      parts: z
        .array(
          z.strictObject({
            what: z.enum(['well', 'water', 'vault', 'drain', 'cesspool']),
            name: Text.optional(),
            from: point,
            to: point,
            wall: z.number().positive().optional().describe('How thick its walls are.'),
            behind: z.boolean().default(false).describe('Lies farther back than the cut.'),
          }),
        )
        .min(1)
        .describe('From the left above to the right below.'),
      measures: z
        .array(z.strictObject({ from: point, to: point }))
        .default([])
        .describe('Distances that somebody measured.'),
      leak: z.array(point).min(2).describe('The way that dirty water could take.'),
      ...claim,
    })
    .optional()
    .describe('A cut through the ground, drawn from what was measured when it was opened.'),
});

const fire = z.strictObject({
  note: Text.optional().describe('Where the map comes from and what is calculated.'),
  buildings: fileIn('json').describe('Churches and whatever else stood out, see `FireBuildings`.'),
  houses: z
    .strictObject({ burnt: z.int().positive(), ...claim })
    .describe('How many burned down, as they were counted afterwards.'),
  wind: z
    .array(
      z.strictObject({
        t: DateText,
        from: z.number().min(0).max(360).describe('Where it blew from, 90 is east.'),
        strength: z.number().min(0).max(1).describe('From calm to a storm. An estimate.'),
        ...claim,
      }),
    )
    .min(1)
    .describe('It carries the smoke. Each entry holds until the next one.'),
  places: z
    .array(
      z.strictObject({
        id: Slug,
        name: Text,
        at: Position,
        t: DateText,
        what: z
          .enum(['begins', 'reached', 'stopped', 'seen'])
          .describe(
            'Whether the fire began, arrived or ended here then. `seen` is what somebody saw from here, it says nothing about when the ground burned.',
          ),
        short: Text.optional().describe(
          'A few words for the list. Without them only the map uses it.',
        ),
        text: Text.optional(),
        ...claim,
      }),
    )
    .min(2)
    .describe('Places with a time in a source. The way of the fire between them is calculated.'),
});

export const Scene = z.strictObject({
  time: Span.describe(
    'When the place looked like this. If it names a calendar, all dates of the scene are written in it, and visitors read them in it too.',
  ),
  clock: z
    .strictObject({
      minutes: z.int().describe('How far the clocks were ahead of Greenwich.'),
      name: Text.describe('What to write after the time.'),
    })
    .optional()
    .describe('If the clocks there did not show Central European Time.'),
  ground: fileIn('geojson').describe('Its features say `what` they are.'),
  landmarks: z
    .array(z.strictObject({ name: Text, at: Position }))
    .default([])
    .describe('Known places that help to find one’s way.'),
  crowds: z
    .array(
      z.strictObject({
        at: Position,
        along: Position.describe('How far the crowd reaches back from `at`.'),
        counts: z.array(crowd).min(1),
        until: DateText.describe('When it had moved on.'),
      }),
    )
    .default([])
    .describe('People who stand and wait.'),
  gates: z
    .array(
      z.strictObject({
        name: Text,
        at: Position,
        way: z
          .array(Position)
          .min(2)
          .describe('The street through it, in the direction in which people went.'),
        checked: z
          .strictObject({ t: DateText, ...claim })
          .optional()
          .describe(
            'From then on some were let through, one by one and with their papers checked.',
          ),
        opened: z.strictObject({ t: DateText, ...claim }).describe('From then on everybody could.'),
        passed: z
          .array(z.strictObject({ time: Span, people: z.int().positive(), ...claim }))
          .default([])
          .describe('How many went through in a stretch of time. Only where somebody counted.'),
      }),
    )
    .default([])
    .describe('Where people got through, and from what minute on.'),
  outbreak: outbreak.optional().describe('A disease that went from house to house.'),
  fire: fire.optional().describe('A fire that went through a city.'),
  closer: z
    .number()
    .min(0)
    .max(6)
    .default(0)
    .describe('Levels of zoom that are added to the views of a story, which end at 14.'),
});
export type Scene = z.infer<typeof Scene>;

/** Properties of a feature in the ground of a scene. */
export const GroundProperties = z.strictObject({
  what: z.enum(GROUND),
  from: DateText.optional(),
  leaves: DateText.optional().describe('From then on it disappears piece by piece, until `to`.'),
  to: DateText.optional().describe('Exclusive.'),
  name: z.string().optional().describe('Of a street, as it was called at the time.'),
  width: z.number().positive().optional().describe('Of a street, in metres.'),
  burnt: z.boolean().optional().describe('Of a block, whether its houses burned down.'),
});
export type Ground = z.infer<typeof GroundProperties>;

/** The file `buildings` of a fire. */
export const FireBuildings = z.array(
  z.strictObject({
    name: Text,
    at: Position.describe('Its middle.'),
    what: z.enum(['church', 'cathedral', 'castle', 'hall']),
    facing: z.number().min(0).max(360).default(90).describe('Where its choir or front looks.'),
    length: z.number().positive().optional().describe('Metres, if somebody measured them.'),
    width: z.number().positive().optional(),
    burnt: z.boolean(),
    t: DateText.optional().describe('When it caught fire, if a source says so.'),
  }),
);
export type FireBuilding = z.infer<typeof FireBuildings>[number];

/** The file `houses` of an outbreak: one entry for every house in which somebody fell ill. */
export const OutbreakHouses = z.array(
  z.strictObject({
    street: z.string(),
    at: Position.describe('The middle of its front.'),
    facing: z.number().min(0).max(360).describe('Where the front looks, 0 is north.'),
    dead: z.int().positive(),
    seized: z
      .array(z.strictObject({ time: Span, people: z.int().positive() }))
      .default([])
      .describe('When they fell ill, where a source says it about this very house.'),
    listed: z
      .boolean()
      .default(true)
      .describe('Whether the list of the street counts them. It leaves out who only worked there.'),
  }),
);
export type OutbreakHouses = z.infer<typeof OutbreakHouses>;

/** The file `streets` of an outbreak: what is known by street and by day. */
export const OutbreakStreets = z.strictObject({
  streets: z.record(
    z.string(),
    z.strictObject({
      people: z.int().positive().optional().describe('Who lived there.'),
      dead: z.int().nonnegative(),
      seized: z.record(DateText, z.int().positive()).describe('Who fell ill by day and died.'),
    }),
  ),
  died: z.record(DateText, z.int().positive()).describe('Deaths by day, in all streets.'),
});
export type OutbreakStreets = z.infer<typeof OutbreakStreets>;

export interface GroundTimes {
  what: Ground['what'];
  from: Instant | null;
  leaves: Instant | null;
  to: Instant | null;
  burnt?: boolean;
  name?: string;
  width?: number;
}

/** A piece of a street, and how far it is from there to the nearest well on foot. */
export interface Way {
  from: LonLat;
  to: LonLat;
  /** Metres. */
  width: number;
  /** Metres to walk from each end. */
  metres: [number, number];
  /** Index of the well. */
  well: number;
}

export interface OutbreakFile {
  houses: {
    street: string;
    at: LonLat;
    facing: number;
    /** One for each person, from below to above. Null where no source knows the day. */
    seized: (Instant | null)[];
  }[];
  streets: Record<string, { people: number | null; dead: number; listed: number }>;
  days: { t: Instant; seized: number; died: number }[];
  ways: Way[];
}

export interface FirePlace {
  id: string;
  name: I18nText;
  at: LonLat;
  t: Instant;
  what: 'begins' | 'reached' | 'stopped' | 'seen';
  /** The source knows the day or the part of a day, but no hour. */
  vague: boolean;
  short?: I18nText;
  text?: I18nText;
}

/** Metres to the east and to the south of where the fire began, minutes since the scene began. */
export interface FireFile {
  origin: LonLat;
  /** When each square of ground caught fire, row by row from the north-west. -1 never did. */
  field: { west: number; north: number; step: number; columns: number; minutes: number[] };
  /**
   * Six numbers for each house: where its middle is, where its front looks, how wide and how deep
   * it is, and when it caught fire. -1 for those that were spared. Lengths are decimetres.
   */
  houses: number[];
  buildings: (Omit<FireBuilding, 'at' | 't'> & {
    at: [number, number];
    length: number;
    width: number;
    minute: number | null;
  })[];
  places: FirePlace[];
  wind: { minute: number; from: number; strength: number }[];
}

/** What clocks and calendars showed at the place of a scene. */
export interface SceneClock {
  minutes: number;
  name: I18nText;
  /** Days that the calendar there was ahead of ours. Negative for the old one. */
  days: number;
}

/** What the compiler makes of a scene for the browser. */
export interface SceneFile {
  record: string;
  start: Instant;
  end: Instant;
  scene: Scene;
  clock?: SceneClock;
  outbreak?: OutbreakFile;
  fire?: FireFile;
  ground: {
    type: 'FeatureCollection';
    features: {
      type: 'Feature';
      properties: GroundTimes;
      geometry:
        | { type: 'MultiLineString'; coordinates: LonLat[][] }
        | { type: 'MultiPolygon'; coordinates: LonLat[][][] };
    }[];
  };
}
