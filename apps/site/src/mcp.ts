import { type Locale, parseSpan } from '@atlas/chronology';
import type { RecordSummary } from '@atlas/format';
import { type Context, Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { z } from 'zod';
import { atlasLink, type Library, tr } from './library.ts';
import { type Page, toMarkdown } from './page.ts';
import { LAST_YEAR } from './pages/year.ts';
import { formatSpan, readYear, yearToSlug } from './time.ts';

/**
 * The atlas as a tool for assistants, in the Model Context Protocol: they can ask instead of
 * guessing, and get the sources along with the answer. Reading only, without sessions or keys.
 *
 * Since 2026-07-28 every request stands for itself. Clients from before begin with `initialize`,
 * and they get what they expect.
 */
const MODERN = ['2026-07-28'];
const LEGACY = ['2025-11-25', '2025-06-18', '2025-03-26'];
const META = 'io.modelcontextprotocol';
const HOUR = 3_600_000;

const INSTRUCTIONS =
  'Yesterglobe is an open atlas of world history. Use it to find out what happened in a period, ' +
  'which states existed in a year, or to read one event with its sources. Years before our era ' +
  'are written like "44 BCE". Every event says how certain it is ("confidence"): pass that on, and ' +
  'name the source. Events marked as imported come from Wikidata and were compared with Wikipedia only. ' +
  'Texts are under CC BY 4.0: credit "Yesterglobe" with a link to the page.';

interface Tool<T> {
  title: string;
  description: string;
  input: z.ZodType<T>;
  run: (input: T, origin: string) => unknown;
}
/** What a tool says when it cannot help. The assistant reads it and tries again. */
class Problem extends Error {}

export function createMcp(
  library: Library,
  find: (path: string) => Page | null,
  originOf: (c: Context) => string,
): Hono {
  const tools = describeTools(library, find);
  const app = new Hono();
  app.use(
    cors({
      origin: '*',
      allowMethods: ['POST'],
      allowHeaders: ['Content-Type', 'Accept', 'MCP-Protocol-Version', 'Mcp-Method', 'Mcp-Name'],
    }),
  );
  app.use(bodyLimit({ maxSize: 64 * 1024 }));
  app.post('/', async (c) => {
    const message = Request.safeParse(await c.req.json().catch(() => null));
    if (!message.success) return failure(c, null, -32600, 'Not a JSON-RPC request', 400);
    const { id, method, params } = message.data;
    if (id === undefined) return c.body(null, 202);

    const asked = params?._meta?.[`${META}/protocolVersion`];
    const header = c.req.header('MCP-Protocol-Version');
    const modern = asked !== undefined || MODERN.includes(header ?? '');
    if (modern) {
      const wrong =
        asked !== header
          ? 'MCP-Protocol-Version'
          : c.req.header('Mcp-Method') !== method
            ? 'Mcp-Method'
            : method === 'tools/call' && c.req.header('Mcp-Name') !== params?.name
              ? 'Mcp-Name'
              : null;
      if (wrong)
        return failure(c, id, -32020, `The header ${wrong} does not match the request`, 400);
      if (!MODERN.includes(String(asked)))
        return failure(c, id, -32022, 'Unsupported protocol version', 400, {
          supported: [...MODERN, ...LEGACY],
          requested: asked,
        });
    }

    const serverInfo = {
      name: 'yesterglobe',
      title: 'Yesterglobe',
      version: library.manifest.revision,
      websiteUrl: originOf(c),
    };
    const answer = (result: Record<string, unknown>, lasting = false) =>
      c.json({
        jsonrpc: '2.0',
        id,
        result: modern
          ? {
              resultType: 'complete',
              ...result,
              ...(lasting ? { ttlMs: HOUR, cacheScope: 'public' } : {}),
              _meta: { [`${META}/serverInfo`]: serverInfo },
            }
          : result,
      });

    switch (method) {
      case 'server/discover':
        return answer(
          {
            supportedVersions: [...MODERN, ...LEGACY],
            capabilities: { tools: {} },
            instructions: INSTRUCTIONS,
          },
          true,
        );
      case 'initialize': {
        const wanted = String(params?.protocolVersion);
        return answer({
          protocolVersion: LEGACY.includes(wanted) ? wanted : LEGACY[0],
          capabilities: { tools: {} },
          serverInfo,
          instructions: INSTRUCTIONS,
        });
      }
      case 'ping':
        return answer({});
      case 'tools/list':
        return answer(
          {
            tools: [...tools].map(([name, { title, description, input }]) => ({
              name,
              title,
              description,
              inputSchema: z.toJSONSchema(input, { io: 'input' }),
              annotations: { readOnlyHint: true, openWorldHint: false },
            })),
          },
          true,
        );
      case 'tools/call': {
        const tool = tools.get(String(params?.name));
        if (!tool) return failure(c, id, -32602, `Unknown tool: ${String(params?.name)}`, 200);
        const input = tool.input.safeParse(params?.arguments ?? {});
        const { content, isError } = input.success
          ? attempt(() => tool.run(input.data, originOf(c)))
          : { content: z.prettifyError(input.error), isError: true };
        const text = typeof content === 'string' ? content : JSON.stringify(content);
        return answer({
          content: [{ type: 'text', text }],
          ...(typeof content === 'string' ? {} : { structuredContent: content }),
          ...(isError ? { isError } : {}),
        });
      }
      default:
        return failure(c, id, -32601, 'Method not found', modern ? 404 : 200);
    }
  });
  app.all('/', (c) =>
    c.text(
      'This address is for assistants that speak the Model Context Protocol. They send POST requests.\n',
      405,
      { Allow: 'POST' },
    ),
  );
  return app;
}

const Request = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.union([z.string(), z.number()]).optional(),
  method: z.string(),
  params: z
    .looseObject({ _meta: z.record(z.string(), z.unknown()).optional(), name: z.unknown() })
    .partial()
    .optional(),
});

function failure(
  c: Context,
  id: string | number | null,
  code: number,
  message: string,
  status: 200 | 400 | 404,
  data?: unknown,
) {
  return c.json(
    { jsonrpc: '2.0', id, error: { code, message, ...(data ? { data } : {}) } },
    status,
  );
}

function attempt(run: () => unknown): { content: unknown; isError?: boolean } {
  try {
    return { content: run() };
  } catch (error) {
    if (error instanceof Problem) return { content: error.message, isError: true };
    throw error;
  }
}

// The tools -------------------------------------------------------------------

const language = z.enum(['en', 'de']).default('en').describe('Language of the answer.');
const limit = (most: number, usual: number) =>
  z.number().int().min(1).max(most).default(usual).describe('At most this many.');

function describeTools(library: Library, find: (path: string) => Page | null) {
  const { store } = library;
  const curated = new Set(
    library.manifest.datasets.filter((d) => d.origin === 'curated').map((d) => d.id),
  );

  const addressOf = (id: string, locale: Locale, origin: string) => {
    const path = library.entries.get(id)?.path;
    return origin + (path ? `/${locale}/${path}` : atlasLink(locale, { r: id }));
  };
  const brief = (r: RecordSummary, locale: Locale, origin: string) => {
    const detail = library.entries.get(r.id)?.detail ?? store.record(r.id);
    return {
      id: r.id,
      title: tr(r.title, locale),
      url: addressOf(r.id, locale, origin),
      date: detail ? formatSpan(detail.time, locale).replaceAll('\u00a0', ' ') : '',
      kind: r.kind,
      importance: r.salience,
      confidence: r.confidence,
      imported: !curated.has(r.dataset),
      ...(detail ? { summary: tr(detail.record.summary, locale) } : {}),
    };
  };

  const tools = new Map<string, Tool<never>>();
  const add = <T>(name: string, tool: Tool<T>) => tools.set(name, tool as unknown as Tool<never>);

  add('search', {
    title: 'Search the atlas',
    description:
      'Finds events, stories, states and armies by words in their name or summary, in German or English. Use `fetch` with an id to read one of them.',
    input: z.object({
      query: z.string().min(1).max(200).describe('A few words, for example "battle of cannae".'),
      language,
      limit: limit(50, 10),
    }),
    run: (input, origin) => ({
      results: store.search(input.query, input.limit).map((r) => brief(r, input.language, origin)),
    }),
  });

  add('fetch', {
    title: 'Read an event',
    description:
      'Returns everything the atlas knows about one event or story: text, numbers as ranges, what it belongs to, and the sources.',
    input: z.object({
      id: z
        .string()
        .max(200)
        .describe('An id from `search` or `what_happened`, such as "rome:founding-of-rome".'),
      language,
    }),
    run: (input, origin) => {
      const { id } = input;
      const locale = input.language;
      const entry = library.entries.get(id);
      const page = entry?.path ? find(`/${locale}/${entry.path}`) : null;
      const detail = store.record(id);
      if (!detail) throw new Problem(`There is no "${id}". Use \`search\` to find the id.`);
      const { record, summary } = detail;
      const wikipedia = record.links?.wikipedia?.[locale];
      const text = page
        ? toMarkdown(page, origin)
        : [
            `# ${tr(record.title, locale)}`,
            formatSpan(detail.time, locale),
            tr(record.summary, locale),
            curated.has(summary.dataset) ? '' : IMPORTED[locale],
            wikipedia ? `Wikipedia: ${wikipedia}` : '',
            record.links?.wikidata ? `https://www.wikidata.org/wiki/${record.links.wikidata}` : '',
          ]
            .filter(Boolean)
            .join('\n\n');
      return {
        ...brief(summary, locale, origin),
        text,
        license: detail.dataset.license,
      };
    },
  });

  add('what_happened', {
    title: 'What happened in a period',
    description:
      'Lists what happened between two dates, the most important first. Can be narrowed to a region, a kind of event or a minimum importance.',
    input: z.object({
      from: z.string().max(40).describe('A date: "1939-09-01", "1939-09", "1648" or "44 BCE".'),
      to: z
        .string()
        .max(40)
        .optional()
        .describe('The last day, month or year. Left out: only `from`.'),
      kind: z
        .string()
        .max(60)
        .regex(/^[a-z-]+(\.[a-z-]+)*$/)
        .default('event')
        .describe('Such as "event.battle", "event.science", "event.politics", "event.disaster".'),
      area: z
        .array(z.number())
        .length(4)
        .optional()
        .describe('Only here: [west, south, east, north] in degrees.'),
      min_importance: z
        .number()
        .int()
        .min(1)
        .max(5)
        .default(1)
        .describe('5 changed the world, 1 mattered locally.'),
      language,
      limit: limit(100, 20),
    }),
    run: (input, origin) => {
      const from = readDate(input.from);
      const to = input.to === undefined ? from : readDate(input.to);
      if (from.start >= to.end) throw new Problem('`from` must be before `to`.');
      const [west, south, east, north] = input.area ?? [];
      const found = store.window({
        from: from.start,
        to: to.end,
        kind: input.kind,
        minSalience: input.min_importance,
        limit: input.limit,
        ...(west !== undefined && south !== undefined && east !== undefined && north !== undefined
          ? { bbox: [west, south, east, north] as [number, number, number, number] }
          : {}),
      });
      return { results: found.map((r) => brief(r, input.language, origin)) };
    },
  });

  add('world_in_year', {
    title: 'The world in a year',
    description: `Which states and empires existed in a year from 3400 BCE to ${LAST_YEAR}, in the order of their size, and what happened around that time. For the shapes of the borders use the address of the GeoJSON at the end of the answer.`,
    input: z.object({ year: z.string().max(40).describe('Such as "1648" or "44 BCE".'), language }),
    run: (input, origin) => {
      const year = readYear(input.year);
      const page = year === null ? null : find(`/${input.language}/years/${yearToSlug(year)}`);
      if (!page) throw new Problem(`The atlas covers the years from 3400 BCE to ${LAST_YEAR}.`);
      return toMarkdown(page, origin);
    },
  });
  return tools as Map<string, Tool<never>>;
}

const IMPORTED = {
  de: 'Aus Wikidata übernommen und nur mit Wikipedia verglichen.',
  en: 'Imported from Wikidata and compared with Wikipedia only.',
};

function readDate(text: string): { start: number; end: number } {
  const year = /^\s*\d{1,4}\s*[a-z.]/i.test(text) || /^\d{1,3}$/.test(text) ? readYear(text) : null;
  const written =
    year === null
      ? text.trim()
      : `${year < 0 ? '-' : ''}${String(Math.abs(year)).padStart(4, '0')}`;
  try {
    const { start } = parseSpan(written);
    return { start: start.earliest, end: start.latest };
  } catch {
    throw new Problem(
      `"${text}" is not a date. Write "1939-09-01", "1939-09", "1648" or "44 BCE".`,
    );
  }
}
