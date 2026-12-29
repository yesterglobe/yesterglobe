import { type Context, Hono } from 'hono';
import type { Place } from './index.ts';
import { markdownPath } from './layout.ts';
import { escapeHtml } from './markdown.ts';
import { type Page, toMarkdown } from './page.ts';
import { LOCALES, REPOSITORY } from './text.ts';
import { othersFirst } from './turns.ts';

const HOURS = 'public, max-age=3600';

/** Lists for machines: what there is, and where. */
export function feeds(places: Place[], originOf: (c: Context) => string): Hono {
  const app = new Hono();
  // Written once and kept: the data only changes when the server starts anew.
  let pages: Promise<Page[]> | null = null;
  const worthFinding = () => {
    pages ??= collect(places);
    return pages;
  };

  app.get('/robots.txt', (c) =>
    c.text(
      [
        '# Everyone is welcome here, search engines and language models alike.',
        '# A map of the site for models: /llms.txt. All data at once: /v1/datasets',
        'User-agent: *',
        'Allow: /',
        '# Terrain for the globe: millions of small pictures without a word in them.',
        'Disallow: /v1/relief/',
        '',
        `Sitemap: ${originOf(c)}/sitemap.xml`,
        '',
      ].join('\n'),
      200,
      { 'Cache-Control': HOURS },
    ),
  );

  app.get('/sitemap.xml', async (c) => {
    const origin = originOf(c);
    const urls = (await worthFinding()).map((page) => {
      const twins = page.twin
        ? LOCALES.map((l) => [l, l === page.locale ? page.path : page.twin] as const)
        : [];
      const english = twins.find(([l]) => l === 'en');
      const versions = [...twins, ...(english ? [['x-default', english[1]] as const] : [])]
        .map(([l, path]) => `<xhtml:link rel="alternate" hreflang="${l}" href="${origin}${path}"/>`)
        .join('');
      const image = page.share.src.startsWith('/photo/')
        ? `<image:image><image:loc>${escapeHtml(origin + page.share.src)}</image:loc></image:image>`
        : '';
      return `<url><loc>${origin}${page.path}</loc>${versions}${image}</url>`;
    });
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${urls.join('\n')}
<url><loc>${origin}/atlas</loc></url>
</urlset>
`;
    return c.body(xml, 200, {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': HOURS,
    });
  });

  app.get('/llms.txt', async (c) => {
    const origin = originOf(c);
    const english = (await worthFinding()).filter((p) => p.locale === 'en');
    const line = (p: Page) =>
      `- [${p.heading}](${origin}${markdownPath(p.path)}): ${p.description}`;
    const section = (title: string, own: Page[]) =>
      own.length > 0 ? `## ${title}\n\n${own.map(line).join('\n')}` : '';
    const under = (folder: string) =>
      english.filter((p) => p.path.startsWith(`/en/${folder}/`) || p.path === `/en/${folder}`);
    const text = [
      '# Yesterglobe',
      '> An open, interactive atlas of world history: a globe, a timeline and every moment in between. It holds the borders of more than 1,600 states and empires since 3400 BCE, sourced events, day-by-day front lines of 1939 and 1940, and narrated stories. In German and English, free, open data.',
      [
        `- Every page is also there as Markdown: add \`.md\` to its address. German pages start with \`${origin}/de/\`, English ones with \`${origin}/en/\`.`,
        `- Borders of any year since 3400 BCE: page \`${origin}/en/years/1648.md\` (before our era \`44-bce.md\`), GeoJSON \`${origin}/v1/borders?at=1648\`.`,
        `- Search: \`${origin}/v1/search?q=caesar\`. Events of a period: \`${origin}/v1/records?during=1939-09\`. API description: ${origin}/openapi.json`,
        `- Assistants can ask the atlas through the Model Context Protocol: ${origin}/mcp (search, read an event, what happened in a period, the world in a year).`,
        `- Every event names its sources and how certain it is. Please pass that on. Cite as "Yesterglobe, CC BY 4.0" with the address of the page.`,
        `- To send someone to a moment on the globe: \`${origin}/atlas#t=1648&lang=en\`, to an event: \`${origin}/atlas#r=rome:founding-of-rome\`.`,
        `- Everything in one file: ${origin}/llms-full.txt. Source code and data: ${REPOSITORY}`,
      ].join('\n'),
      section('Stories', under('stories')),
      section('Topics', under('topics')),
      section('World maps by year', under('years')),
      section('Data', under('data')),
      section(
        'Documentation',
        under('docs').filter((p) => !p.path.includes('/decisions/')),
      ),
      section('Optional', [
        ...under('docs').filter((p) => p.path.includes('/decisions/')),
        ...under('events'),
      ]),
    ];
    return c.text(`${text.filter(Boolean).join('\n\n')}\n`, 200, { 'Cache-Control': HOURS });
  });

  app.get('/llms-full.txt', async (c) => {
    const origin = originOf(c);
    const text = (await worthFinding())
      .filter((p) => p.locale === 'en' && !p.path.includes('/decisions/'))
      .map((p) => `<!-- ${origin}${p.path} -->\n\n${toMarkdown(p, origin)}`)
      .join('\n---\n\n');
    return c.text(text, 200, { 'Cache-Control': HOURS, 'X-Robots-Tag': 'noindex' });
  });

  return app;
}

/** Thousands of pages take many seconds. Visitors are not to wait for that, so they come first. */
async function collect(places: Place[]): Promise<Page[]> {
  const found: Page[] = [];
  for (const place of places) {
    const page = place.page();
    if (page && !page.thin) found.push(page);
    await othersFirst();
  }
  return found;
}
