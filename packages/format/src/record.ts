import { z } from 'zod';
import { type ComponentData, components } from './components/index.ts';
import { Citation, Confidence, KindPath, RecordId, Span, Text } from './primitives.ts';

const optionalComponents = Object.fromEntries(
  Object.entries(components).map(([name, schema]) => [name, schema.optional()]),
) as { [K in keyof typeof components]: z.ZodOptional<(typeof components)[K]> };

export const RecordSchema = z
  .strictObject({
    $schema: z.string().optional(),
    id: RecordId,
    kind: KindPath,
    title: Text,
    summary: Text.optional(),
    time: Span,
    salience: z
      .int()
      .min(1)
      .max(5)
      .default(3)
      .describe('5 changed the world and shows at any zoom; 1 matters locally.'),
    confidence: Confidence.default('documented'),
    links: z
      .strictObject({
        wikidata: z
          .string()
          .regex(/^Q\d+$/)
          .optional(),
        wikipedia: z
          .record(z.string(), z.string())
          .optional()
          .describe('Article title by language.'),
        more: z.array(z.strictObject({ title: Text, url: z.url() })).optional(),
      })
      .optional(),
    sources: z.array(Citation).default([]),
    components: z
      .object(optionalComponents)
      .catchall(z.unknown())
      .superRefine((value, ctx) => {
        for (const key of Object.keys(value)) {
          if (!(key in components) && !key.startsWith('x-')) {
            ctx.addIssue({
              code: 'custom',
              path: [key],
              message: `unknown component. Known: ${Object.keys(components).join(', ')}. Experiments start with "x-".`,
            });
          }
        }
      })
      .default({}),
  })
  .describe('One thing that existed or happened.');

export type AtlasRecord = Omit<z.infer<typeof RecordSchema>, 'components'> & {
  components: Partial<ComponentData> & { [experiment: `x-${string}`]: unknown };
};
