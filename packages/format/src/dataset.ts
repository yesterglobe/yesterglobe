import { z } from 'zod';
import { Position, Slug, Span, Text } from './primitives.ts';

/**
 * A dataset is a folder with one maintainer, one licence and one scope. It is the
 * unit of review, of attribution and of removal.
 */
export const DatasetSchema = z.strictObject({
  $schema: z.string().optional(),
  id: Slug,
  title: Text,
  description: Text,
  license: z.string().describe('SPDX identifier.'),
  attribution: z.string(),
  homepage: z.url().optional(),
  origin: z
    .enum(['curated', 'imported'])
    .describe('curated: written and reviewed here. imported: taken over from another project.'),
  scope: z.strictObject({
    time: Span,
    bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
  }),
  priority: z
    .int()
    .default(0)
    .describe('Within its scope, a territory dataset replaces those with a lower priority.'),
  contents: z.array(
    z.discriminatedUnion('type', [
      z.strictObject({
        type: z.literal('records'),
        path: z.string().describe('Folder of JSON files with one record each, or an .ndjson file.'),
      }),
      z.strictObject({
        type: z.literal('territories'),
        path: z.string().describe('GeoJSON, relative to the dataset or to the download cache.'),
        adapter: z.enum(['atlas', 'cliopatria']),
        download: z
          .strictObject({ url: z.url(), sha256: z.string().length(64) })
          .optional()
          .describe('For sources too large to keep in Git. Pinned by checksum.'),
      }),
      z.strictObject({ type: z.literal('weather'), path: z.string() }),
    ]),
  ),
});
export type Dataset = z.infer<typeof DatasetSchema>;

/** Properties of a feature in a territories file read by the `atlas` adapter. */
export const TerritoryProperties = z.strictObject({
  entity: z
    .string()
    .describe(
      'Stable key; all periods of one state share it. `people:…` is the land of a people: it lies across the borders of states and replaces none.',
    ),
  name: Text,
  from: z.string(),
  to: z.string().nullable().describe('Exclusive: the day the next state of affairs begins.'),
  wikidata: z.string().optional(),
  source: z.string().optional(),
});
export type Territory = z.infer<typeof TerritoryProperties>;

export const SourceSchema = z.strictObject({
  id: Slug,
  title: z.string(),
  authors: z.array(z.string()).default([]),
  year: z.int().optional(),
  publisher: z.string().optional(),
  url: z.url().optional(),
  isbn: z.string().optional(),
  type: z.enum(['book', 'article', 'archive', 'encyclopedia', 'dataset', 'treaty', 'website']),
});
export const SourcesFile = z.strictObject({
  $schema: z.string().optional(),
  sources: z.array(SourceSchema),
});
export type Source = z.infer<typeof SourceSchema>;

export const KindSchema = z.strictObject({
  label: Text,
  description: Text.optional(),
  requires: z.array(z.string()).optional().describe('Components a record of this kind must have.'),
});
export const KindsFile = z.strictObject({
  $schema: z.string().optional(),
  kinds: z.record(z.string(), KindSchema),
});
export type Kind = z.infer<typeof KindSchema>;

const Hex = z.string().regex(/^#[0-9a-f]{6}$/i);

/** Everything about looks lives here, so that data never has to mention it. */
export const PresentationFile = z.strictObject({
  $schema: z.string().optional(),
  marks: z
    .record(z.string(), z.strictObject({ mark: z.string(), color: Hex, glyph: z.string() }))
    .describe('By kind; a kind without an entry inherits from its parent.'),
  actors: z.record(z.string(), Hex).describe('Colour by entity key or record id.'),
  territoryPalette: z.array(Hex).min(8),
  eras: z
    .array(
      z.strictObject({
        at: z.string(),
        name: Text,
        colors: z.strictObject({
          abyss: Hex,
          ocean: Hex,
          shelf: Hex,
          lowland: Hex,
          upland: Hex,
          summit: Hex,
          coast: Hex,
          river: Hex,
          halo: Hex,
          ink: Hex,
        }),
      }),
    )
    .min(1)
    .describe('The look of the map by period. The renderer blends between neighbours.'),
  chapters: z.array(
    z.strictObject({ id: Slug, title: Text, time: Span, center: Position, zoom: z.number() }),
  ),
});
export type Presentation = z.infer<typeof PresentationFile>;

const Download = z.strictObject({ url: z.url(), sha256: z.string().length(64) });
export const VoiceSchema = z.strictObject({
  name: z.string(),
  model: Download.describe('A voice for Piper, pinned by checksum.'),
  config: Download,
  pace: z.number().min(0.5).max(2).describe('Above 1 is slower than the model speaks by itself.'),
  license: z.string().describe('SPDX identifier, or "Public Domain".'),
  attribution: z.string(),
  homepage: z.url(),
  names: z
    .record(z.string(), z.string())
    .describe(
      'How to say names, in the phonetic alphabet. Changing one records its sentences anew.',
    ),
});
/** Who reads the stories aloud. */
export const VoicesFile = z.strictObject({
  $schema: z.string().optional(),
  de: VoiceSchema,
  en: VoiceSchema,
});
export type VoiceModel = z.infer<typeof VoiceSchema>;
export type Voices = z.infer<typeof VoicesFile>;
