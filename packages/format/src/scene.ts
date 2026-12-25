import type { Instant } from '@atlas/chronology';
import { z } from 'zod';
import { claim, DateText, type LonLat, Position, Span, Text } from './primitives.ts';

/**
 * `x-scene`, an experiment: a place seen from close by, for moments that were decided in streets
 * and not between countries. It is checked like every component, but it can still change. See
 * docs/adr/0016-scenes-seen-from-close-by.md.
 */

/** What can lie on the ground of a scene, from below to above. */
export const GROUND = ['water', 'street', 'strip', 'inner-wall', 'wall'] as const;

/** People at one place, counted by someone who was there. */
const crowd = z.strictObject({
  t: DateText,
  people: z.int().positive().describe('With a range in the source, the middle of it.'),
  ...claim,
});

export const Scene = z.strictObject({
  time: Span.describe('When the place looked like this.'),
  ground: z
    .string()
    .describe('GeoJSON in the folder of the dataset. Its features say `what` they are.'),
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
});
export type Scene = z.infer<typeof Scene>;

/** Properties of a feature in the ground of a scene. */
export const GroundProperties = z.strictObject({
  what: z.enum(GROUND),
  from: DateText.optional(),
  leaves: DateText.optional().describe('From then on it disappears piece by piece, until `to`.'),
  to: DateText.optional().describe('Exclusive.'),
});
export type Ground = z.infer<typeof GroundProperties>;

export interface GroundTimes {
  what: Ground['what'];
  from: Instant | null;
  leaves: Instant | null;
  to: Instant | null;
}

/** What the compiler makes of a scene for the browser. */
export interface SceneFile {
  record: string;
  start: Instant;
  end: Instant;
  scene: Scene;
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
