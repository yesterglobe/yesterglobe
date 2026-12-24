import type { Locale } from '@atlas/chronology';

export interface Link {
  name: string;
  href: string;
}

export interface ShareImage {
  /** Path on this server. */
  src: string;
  alt: string;
  width?: number;
  height?: number;
}

/**
 * What a page says, before anyone decides how it looks. The HTML for people, the Markdown for
 * language models and the data for search engines all come from here.
 */
export interface Page {
  locale: Locale;
  /** Address on this server, without an ending. */
  path: string;
  /** The same page in the other language. Some references exist in English only. */
  twin?: string;
  kind: 'home' | 'record' | 'story' | 'list' | 'year' | 'doc';
  /** For the tab and the search result, may be longer than the heading. */
  title: string;
  description: string;
  heading: string;
  /** One line under the heading, in Markdown: kind, date, place. */
  meta?: string;
  /** What it is about, in one or two sentences. Markdown. */
  lead?: string;
  body: string;
  actions?: Link[];
  /** The way from the start page to here, without this page. */
  crumbs: Link[];
  /** Neighbours in time or in the order of the docs. */
  before?: Link;
  after?: Link;
  /** Where on the ruler of all history this page stands, in days. */
  span?: { start: number; end: number };
  share: ShareImage;
  /** Statements in the vocabulary of schema.org, without what every page says about itself. */
  data: Record<string, unknown>[];
  /** Too little of our own to be worth a visit from a search engine. */
  thin?: boolean;
  /** Maps by address. They are drawn into the page and also exist as files. */
  maps?: Map<string, () => string>;
  /** Shown instead of the body where Markdown is not enough. */
  html?: string;
  /** A list of the headings is worth its room. */
  contents?: boolean;
  /** Navigation between pages of one kind. */
  aside?: { title: string; links: (Link & { current?: boolean })[] }[];
}

/** The page as one text, for everyone who reads without a browser. */
export function toMarkdown(page: Page, origin: string): string {
  const actions = page.actions?.map((a) => `- [${a.name}](${a.href})`).join('\n');
  const near = [page.before, page.after].flatMap((l) => (l ? [`- [${l.name}](${l.href})`] : []));
  const text = [
    `# ${page.heading}`,
    page.meta,
    page.lead,
    page.body.trim(),
    [actions, ...near].filter(Boolean).join('\n'),
  ]
    .filter(Boolean)
    .join('\n\n');
  // Whoever reads this has left the server behind, so every address has to be complete. Spaces that
  // keep a line together are of no use to them either.
  return `${text.replace(/\]\(\//g, `](${origin}/`).replaceAll('\u00a0', ' ')}\n`;
}

/** Cuts at the end of a sentence if there is one, else between two words. */
export function shorten(text: string, most = 158): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= most) return clean;
  const cut = clean.slice(0, most - 1);
  const sentence = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
  // A date such as "7. September" also has a dot and a space.
  if (sentence > most * 0.55 && !/\d$/.test(cut.slice(0, sentence)))
    return cut.slice(0, sentence + 1);
  return `${cut.slice(0, cut.lastIndexOf(' ')).replace(/[,;:–-]$/, '')} …`;
}
