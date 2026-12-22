import { z } from 'zod';
import { claim, DateText, Position, RecordId, Span, Text } from '../primitives.ts';

/**
 * Components are the vocabulary of the atlas. A record is an identity; what is
 * known about it is said in components. To teach the atlas something new, add a
 * component here and a visual in the web app. No other layer changes.
 *
 * A component says what happened, never how it looks. Colours, sizes and
 * animations belong to data/presentation.
 */

/** Where something is, if it does not move. */
export const place = z.strictObject({
  at: Position,
  name: Text.optional().describe(
    'The name of the place at the time, if it differs from the title.',
  ),
  radiusKm: z.number().positive().optional(),
  ...claim,
});

/** Something that moves: an army, a ship, a person, an idea. */
export const track = z.strictObject({
  actor: RecordId.optional(),
  means: z.enum(['army', 'armour', 'air', 'naval', 'person', 'trade']).default('army'),
  path: z
    .array(z.strictObject({ t: DateText, at: Position, place: z.string().optional(), ...claim }))
    .min(2),
});

/**
 * A moving front, described by facts instead of drawn lines: which place changed
 * hands, and when. The compiler interpolates the time of arrival between those
 * places, and the front is the line where arrival time equals now. Correcting the
 * front therefore means correcting a single date, with a source.
 */
export const advance = z.strictObject({
  actor: RecordId.describe('Who advances.'),
  against: z.array(RecordId).min(1).describe('Who is pushed back.'),
  theatre: z
    .strictObject({
      dataset: z.string(),
      entities: z.array(z.string()).min(1),
      at: DateText,
      bbox: z
        .tuple([z.number(), z.number(), z.number(), z.number()])
        .optional()
        .describe('West, south, east, north. Leaves out overseas parts of these countries.'),
    })
    .describe('The countries in which the front moves; their borders clip the result.'),
  origin: z
    .array(z.strictObject({ t: DateText, line: z.array(Position).min(2) }))
    .min(1)
    .describe('Lines from which the advance starts, with the time it starts there.'),
  anchors: z
    .array(
      z.strictObject({
        t: DateText.describe('When control passed to the actor.'),
        at: Position,
        place: z.string(),
        ...claim,
      }),
    )
    .min(3),
  halts: z
    .array(
      z.strictObject({
        from: DateText,
        until: DateText,
        line: z.array(Position).min(2),
        ...claim,
      }),
    )
    .default([])
    .describe('Lines on which the front stood still, such as a river, and for how long.'),
  limit: z
    .array(Position)
    .min(2)
    .optional()
    .describe('A line the advance never crossed. Places beyond it stay untouched.'),
  heldUntil: DateText.optional().describe(
    'Until when the occupied area is shown by this front. After that, territories take over.',
  ),
  pockets: z
    .array(
      z.strictObject({
        place: z.string(),
        at: Position,
        radiusKm: z.number().positive(),
        encircled: DateText,
        fell: DateText,
        ...claim,
      }),
    )
    .default([])
    .describe('Encircled areas that held out after the front had passed.'),
});

export const parties = z.array(
  z.strictObject({
    actor: RecordId,
    role: z.enum(['attacker', 'defender', 'signatory', 'victim', 'perpetrator', 'participant']),
  }),
);

export const narrative = z.strictObject({
  body: Text.describe('Paragraphs separated by a blank line. Written for the atlas, never copied.'),
  significance: Text.optional().describe('One sentence: why it mattered.'),
  ...claim,
});

export const media = z.array(
  z.strictObject({
    type: z.enum(['image', 'video', 'audio']),
    commons: z.string().describe('File name on Wikimedia Commons, without the "File:" prefix.'),
    caption: Text,
    credit: z.string(),
    license: z.string(),
  }),
);

/** Quantities are ranges, because sources disagree. */
export const metrics = z.array(
  z
    .strictObject({
      measure: z.enum(['killed', 'casualties', 'captured', 'strength', 'displaced', 'victims']),
      of: RecordId.optional(),
      low: z.number().nonnegative().optional(),
      best: z.number().nonnegative().optional(),
      high: z.number().nonnegative().optional(),
      ...claim,
    })
    .refine((m) => m.low !== undefined || m.best !== undefined || m.high !== undefined, {
      message: 'needs at least one of low, best, high',
    }),
);

export const relations = z.array(
  z.strictObject({
    type: z.enum(['part-of', 'caused-by', 'follows', 'about']),
    to: RecordId,
    ...claim,
  }),
);

/** A guided story: an ordered list of moments, each with a time and a view. */
export const story = z.strictObject({
  steps: z
    .array(
      z.strictObject({
        time: Span.describe('The clock runs from start to end while the step is on screen.'),
        seconds: z.number().positive().describe('How long that takes.'),
        view: z.strictObject({
          center: Position,
          zoom: z.number().min(0).max(14),
          pitch: z.number().min(0).max(75).optional(),
          bearing: z.number().min(-180).max(180).optional(),
        }),
        focus: RecordId.optional(),
        layers: z.array(z.string()).optional(),
        heading: Text,
        text: Text,
      }),
    )
    .min(2),
});

export const components = {
  place,
  track,
  advance,
  parties,
  narrative,
  media,
  metrics,
  relations,
  story,
} as const;

export type ComponentName = keyof typeof components;
export type ComponentData = { [K in ComponentName]: z.infer<(typeof components)[K]> };
