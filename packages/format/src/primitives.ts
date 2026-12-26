import { parseDate, parseSpan, type SpanInput } from '@atlas/chronology';
import { z } from 'zod';

/** `namespace:slug`. Permanent: links and other records rely on it. */
export const RecordId = z
  .string()
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*:[a-z0-9]+(?:-[a-z0-9]+)*$/,
    'expected namespace:slug in kebab-case',
  )
  .describe('Permanent identifier, e.g. "ww2:battle-of-westerplatte".');

export const Slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'expected kebab-case');

/**
 * A file that lies in the folder of its dataset. Data comes from everywhere, so a path never leads
 * out of there.
 */
export const fileIn = (ending: 'json' | 'geojson' | 'webp') =>
  z
    .string()
    .regex(
      new RegExp(`^(?:[a-z0-9][a-z0-9-]*/)*[a-z0-9][a-z0-9-]*\\.${ending}$`),
      `expected a .${ending} file inside of the dataset`,
    );

export const KindPath = z
  .string()
  .regex(/^[a-z]+(?:\.[a-z-]+)*$/, 'expected a dotted path')
  .describe('A kind from data/ontology/kinds.json, e.g. "event.battle".');

/** German and English are required so that nothing ships half translated. */
export const Text = z
  .object({ de: z.string().min(1), en: z.string().min(1) })
  .catchall(z.string().min(1))
  .describe('Text by language code.');

const issue = (error: unknown) => (error instanceof Error ? error.message : String(error));

export const DateText = z
  .string()
  .superRefine((text, ctx) => {
    try {
      parseDate(text);
    } catch (error) {
      ctx.addIssue({ code: 'custom', message: issue(error) });
    }
  })
  .describe('EDTF date: 1939, 1939-09, 1939-09-01, 1939-09-01T04:47+01:00, -0043-03-15, 0632~');

export const Span = z
  .union([
    z.string(),
    z.strictObject({
      start: z.string(),
      end: z.string().nullable().optional(),
      calendar: z.enum(['gregorian', 'julian']).optional(),
    }),
  ])
  .superRefine((span, ctx) => {
    try {
      parseSpan(span as SpanInput);
    } catch (error) {
      ctx.addIssue({ code: 'custom', message: issue(error) });
    }
  })
  .describe('One EDTF date, or a start and an end. "end": null means ongoing.');

export const Position = z
  .tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)])
  .describe('[longitude, latitude] in WGS 84.');

/** With its unit, so that everybody can compare it with the source. */
export const quantity = (units: string, example: string) =>
  z
    .string()
    .regex(new RegExp(`^-?\\d+(?:\\.\\d+)? (?:${units})$`), 'expected a number and a unit')
    .describe(`As the source has it, e.g. "${example}".`);

/**
 * How sure we are. The renderer must show the difference: `approximate` and
 * `disputed` never look the same as `documented`.
 */
export const Confidence = z.enum(['documented', 'approximate', 'disputed', 'legendary', 'derived']);

/** A pointer into data/sources, or a plain web address. */
export const Citation = z.strictObject({
  source: Slug.optional().describe('Id of an entry in data/sources.'),
  url: z.url().optional(),
  title: z.string().optional(),
  locator: z.string().optional().describe('Page, chapter, section or map sheet.'),
});

/** The fields every single claim may carry, whatever component it sits in. */
export const claim = {
  confidence: Confidence.optional(),
  sources: z.array(Citation).optional(),
  note: Text.optional(),
};

export type I18nText = z.infer<typeof Text>;
export type LonLat = z.infer<typeof Position>;
export type ConfidenceLevel = z.infer<typeof Confidence>;
export type CitationInput = z.infer<typeof Citation>;
