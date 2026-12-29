import { RecordSchema } from '@atlas/format';
import { z } from 'zod';

const text = (description: string, example?: unknown) => ({
  description,
  schema: { type: 'string', ...(example === undefined ? {} : { example }) },
});
const query = (name: string, description: string, schema: object, required = false) => ({
  name,
  in: 'query',
  required,
  description,
  schema,
});
const answer = (description: string, schema: object, type = 'application/json') => ({
  description,
  content: { [type]: { schema } },
});
const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const missing = answer('There is nothing at this address.', ref('Problem'));
const wrong = answer('A parameter is missing or cannot be read.', ref('Problem'));

/** The API for programs and for agents, in the form their tools read. */
export function describeApi(origin: string) {
  return {
    openapi: '3.1.0',
    info: {
      title: 'Yesterglobe',
      version: '1',
      summary: 'An open atlas of world history',
      description:
        'Borders of all states since 3400 BCE, sourced historical events and guided stories. Read-only, without a key. Dates follow EDTF: 1939, 1939-09, 1939-09-01. There is a year 0, so 44 BCE is -0043. Dates before 15 October 1582 are Julian. Positions are [longitude, latitude]. Please name the source of what you use; every dataset states its licence.',
      license: {
        name: 'CC BY 4.0 for our own data',
        url: 'https://creativecommons.org/licenses/by/4.0/',
      },
      contact: { url: 'https://github.com/yesterglobe/yesterglobe/issues' },
    },
    servers: [{ url: origin }],
    externalDocs: { url: `${origin}/en/docs/data-and-api`, description: 'Guide with examples' },
    paths: {
      '/v1/search': {
        get: {
          operationId: 'search',
          summary: 'Find events by words in their title or summary, in German or English',
          parameters: [
            query('q', 'Words or their beginnings.', { type: 'string', example: 'caesar' }, true),
            query('limit', 'At most this many.', {
              type: 'integer',
              minimum: 1,
              maximum: 50,
              default: 12,
            }),
          ],
          responses: { 200: answer('The best matches first.', ref('Records')) },
        },
      },
      '/v1/records': {
        get: {
          operationId: 'listRecords',
          summary: 'List what happened in a period, the most important first',
          parameters: [
            query('during', 'A date, or two dates with a slash in between.', {
              type: 'string',
              examples: ['1939-09', '1939-09-01/1939-10-06', '-0043'],
            }),
            query(
              'kind',
              'Only this kind and what belongs to it. "event" leaves out states and stories.',
              { type: 'string', examples: ['event', 'event.battle', 'event.science'] },
            ),
            query(
              'bbox',
              'Only here: west,south,east,north in degrees. Records without a place are always included.',
              { type: 'string', example: '14,49,24,55' },
            ),
            query(
              'salience',
              'Only this important or more. 5 changed the world, 1 mattered locally.',
              {
                type: 'integer',
                minimum: 1,
                maximum: 5,
                default: 1,
              },
            ),
            query('limit', 'At most this many.', {
              type: 'integer',
              minimum: 1,
              maximum: 5000,
              default: 2000,
            }),
            query('from', 'Instead of `during`: days since 1970-01-01.', { type: 'number' }),
            query('to', 'Instead of `during`: days since 1970-01-01, exclusive.', {
              type: 'number',
            }),
          ],
          responses: { 200: answer('Summaries of the records.', ref('Records')), 400: wrong },
        },
      },
      '/v1/records/{id}': {
        get: {
          operationId: 'getRecord',
          summary: 'Read one record with its text, sources and relations',
          parameters: [
            {
              name: 'id',
              in: 'path',
              required: true,
              ...text('Identifier of the record.', 'ww2:battle-of-wizna'),
            },
          ],
          responses: { 200: answer('The record.', ref('RecordDetail')), 404: missing },
        },
      },
      '/v1/borders': {
        get: {
          operationId: 'getBorders',
          summary: 'Get the borders of all states on one day as GeoJSON',
          parameters: [
            query(
              'at',
              'A date. A whole year stands for its middle.',
              { type: 'string', examples: ['1648', '1939-09-01', '-0043'] },
              true,
            ),
          ],
          responses: {
            200: answer(
              'One feature for each state, with its name and for how long exactly these borders were in force. `to` is null where they still are.',
              { type: 'object', description: 'GeoJSON FeatureCollection' },
              'application/geo+json',
            ),
            400: wrong,
          },
        },
      },
      '/v1/datasets': {
        get: {
          operationId: 'listDatasets',
          summary: 'List all datasets with licence, origin and downloads',
          responses: {
            200: answer('The datasets.', {
              type: 'object',
              properties: { datasets: { type: 'array', items: { type: 'object' } } },
            }),
          },
        },
      },
      '/v1/datasets/{name}': {
        get: {
          operationId: 'downloadDataset',
          summary: 'Download a whole dataset',
          parameters: [
            {
              name: 'name',
              in: 'path',
              required: true,
              ...text(
                'Identifier with one of the endings .json, .geojson and .csv.',
                'rome.geojson',
              ),
            },
          ],
          responses: {
            200: {
              description: 'The file.',
              content: {
                'application/json': { schema: { type: 'object' } },
                'application/geo+json': { schema: { type: 'object' } },
                'text/csv': { schema: { type: 'string' } },
              },
            },
            404: missing,
          },
        },
      },
      '/v1/manifest': {
        get: {
          operationId: 'getManifest',
          summary: 'Read what the atlas contains: datasets, kinds of events, stories and files',
          responses: { 200: answer('The table of contents.', { type: 'object' }) },
        },
      },
    },
    components: {
      schemas: {
        Problem: { type: 'object', properties: { error: { type: 'string' } }, required: ['error'] },
        Records: {
          type: 'object',
          required: ['records'],
          properties: { records: { type: 'array', items: ref('RecordSummary') } },
        },
        RecordSummary: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            kind: { type: 'string', description: 'For example event.battle' },
            title: { type: 'object', additionalProperties: { type: 'string' } },
            start: { type: 'number', description: 'Days since 1970-01-01' },
            end: { type: 'number', description: 'Days since 1970-01-01, exclusive' },
            precision: { enum: ['century', 'decade', 'year', 'month', 'day', 'minute'] },
            salience: { type: 'integer', minimum: 1, maximum: 5 },
            confidence: { enum: ['documented', 'approximate', 'disputed', 'legendary', 'derived'] },
            at: {
              type: ['array', 'null'],
              items: { type: 'number' },
              description: '[longitude, latitude]',
            },
            dataset: { type: 'string' },
          },
        },
        RecordDetail: {
          type: 'object',
          properties: {
            record: ref('Record'),
            summary: ref('RecordSummary'),
            sources: { type: 'object', description: 'Works that the citations refer to, by id' },
            related: { type: 'array', items: { type: 'object' } },
            dataset: { type: 'object', description: 'Title, licence and attribution' },
          },
        },
        Record: recordSchema,
      },
    },
  };
}

/** The same definition that checks the data. */
const { $schema: _, ...recordSchema } = z.toJSONSchema(RecordSchema, {
  io: 'output',
  unrepresentable: 'any',
});
