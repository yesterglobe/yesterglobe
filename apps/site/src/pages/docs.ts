import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { Locale } from '@atlas/chronology';
import type { Library } from '../library.ts';
import { strip } from '../markdown.ts';
import { type Page, shorten } from '../page.ts';
import { fileOnGitHub, LOCALES, otherLocale, REPOSITORY, TEXT } from '../text.ts';

interface Doc {
  /** Address below `/docs`, empty for the first page. */
  slug: string;
  locale: Locale;
  group: Group;
  order: number;
  title: string;
  /** What the search result says, if it should say more than the heading. */
  long: string;
  description: string;
  lead: string;
  body: string;
  /** Where it is written, relative to the repository. */
  file: string;
}
type Group = 'contribute' | 'use' | 'reference' | 'decisions';

const GROUPS: Record<Locale, Record<Group, string>> = {
  de: {
    contribute: 'Mitmachen',
    use: 'Verwenden',
    reference: 'Nachschlagen (englisch)',
    decisions: 'Entscheidungen (englisch)',
  },
  en: {
    contribute: 'Contribute',
    use: 'Use',
    reference: 'Reference',
    decisions: 'Decisions',
  },
};

/** Documents that developers read in the repository. They are written once, in English. */
const REFERENCE: { file: string; slug: string; description: string }[] = [
  {
    file: 'docs/data-format.md',
    slug: 'data-format',
    description:
      'The open JSON format for historical events, borders and front lines: records, components, dates before our era, uncertainty and sources.',
  },
  {
    file: 'docs/architecture.md',
    slug: 'architecture',
    description:
      'How Yesterglobe is built: open data, a compiler, a read-only API and a WebGL globe. What each part may know and how to extend it.',
  },
  {
    file: 'docs/hosting.md',
    slug: 'hosting',
    description:
      'Run your own history atlas: the Docker image, a small server with Docker Compose and Caddy, updates, legal notice and privacy.',
  },
  {
    file: 'docs/roadmap.md',
    slug: 'roadmap',
    description: 'What could come next for Yesterglobe, and where help is welcome.',
  },
  {
    file: 'GOVERNANCE.md',
    slug: 'governance',
    description: 'How decisions about the atlas, its data and its format are made.',
  },
];

/** All documents, read once when the server starts. */
export class Shelf {
  readonly docs: Doc[] = [];
  readonly #root: string;
  readonly #byFile = new Map<string, Doc>();

  constructor(root: string) {
    this.#root = root;
    for (const locale of LOCALES) {
      const folder = `docs/guide/${locale}`;
      for (const name of this.#list(folder)) this.#add(this.#guide(`${folder}/${name}`, locale));
    }
    REFERENCE.forEach(({ file, slug, description }, order) => {
      this.#add(this.#reference(file, slug, 'reference', order, description));
    });
    this.#list('docs/adr').forEach((name, order) => {
      const slug = `decisions/${name.replace(/\.md$/, '')}`;
      this.#add(this.#reference(`docs/adr/${name}`, slug, 'decisions', order));
    });
    this.docs.sort((a, b) => a.order - b.order);
  }

  find(locale: Locale, slug: string): Doc | undefined {
    return this.docs.find((d) => d.locale === locale && d.slug === slug);
  }

  /** Links between documents work on GitHub. Here they lead to pages where there are some. */
  resolve(from: Doc, href: string): string {
    if (/^(https?:|mailto:|#|\/)/.test(href)) return href;
    const [target = '', hash] = href.split('#');
    const file = path.posix.normalize(path.posix.join(path.posix.dirname(from.file), target));
    const anchor = hash ? `#${hash}` : '';
    const doc = this.#byFile.get(file);
    if (doc) return addressOf(doc) + anchor;
    if (/\.(png|jpe?g|svg|webp)$/.test(file)) return `/site/docs/${path.posix.basename(file)}`;
    return (file.includes('.') ? fileOnGitHub(file) : `${REPOSITORY}/tree/main/${file}`) + anchor;
  }

  #list(folder: string): string[] {
    const full = path.join(this.#root, folder);
    return existsSync(full)
      ? readdirSync(full)
          .filter((f) => f.endsWith('.md'))
          .sort()
      : [];
  }

  #add(doc: Doc | null): void {
    if (!doc) return;
    this.docs.push(doc);
    this.#byFile.set(doc.file, doc);
  }

  #guide(file: string, locale: Locale): Doc {
    const text = readFileSync(path.join(this.#root, file), 'utf8');
    const [, head = '', rest = ''] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text) ?? [];
    const facts = Object.fromEntries(
      head.split('\n').map((line) => {
        const at = line.indexOf(':');
        const value = line.slice(at + 1).trim();
        return [line.slice(0, at), value.replace(/^(['"])(.*)\1$/, '$2')];
      }),
    );
    for (const key of ['title', 'description', 'group', 'order'])
      if (!facts[key]) throw new Error(`${file}: "${key}" is missing at the top`);
    const name = path.posix.basename(file, '.md');
    return {
      slug: name === 'index' ? '' : name,
      locale,
      group: facts.group === 'use' ? 'use' : 'contribute',
      order: Number(facts.order),
      description: facts.description ?? '',
      long: facts.title ?? '',
      file,
      ...split(rest),
    };
  }

  #reference(
    file: string,
    slug: string,
    group: Group,
    order: number,
    description?: string,
  ): Doc | null {
    const full = path.join(this.#root, file);
    if (!existsSync(full)) return null;
    const parts = split(readFileSync(full, 'utf8'));
    return {
      slug,
      locale: 'en',
      group,
      order: 100 + order,
      description: description ?? shorten(strip(firstWords(parts))),
      long: group === 'decisions' ? `${parts.title} (decision)` : `${parts.title}: documentation`,
      file,
      ...parts,
    };
  }
}

/** What a decision is about stands below its status and its first heading. */
const firstWords = ({ lead, body }: Pick<Doc, 'lead' | 'body'>) =>
  `${lead}\n\n${body}`.replace(/^(#|\*\*Status:).*$/gm, '').trim();

/** Heading, first paragraph and the rest. */
function split(text: string): Pick<Doc, 'title' | 'lead' | 'body'> {
  const [, title = '', rest = ''] = /^\s*#\s+(.*)\n([\s\S]*)$/.exec(text) ?? [null, '', text];
  const [, lead = '', body = rest] =
    /^\s*([A-ZÄÖÜ*_[`][^\n]*(?:\n[^\n#|`-][^\n]*)*)\n\n([\s\S]*)$/.exec(rest) ?? [];
  return { title: title.trim(), lead: lead.replace(/\n/g, ' '), body };
}

export const addressOf = ({ locale, slug }: Doc) => `/${locale}/docs${slug ? `/${slug}` : ''}`;

export function docPage(library: Library, shelf: Shelf, locale: Locale, slug: string): Page | null {
  const doc = shelf.find(locale, slug);
  if (!doc) return null;
  const t = TEXT[locale];
  const twin = shelf.find(otherLocale(locale), slug);
  const rewrite = (text: string) =>
    text.replace(
      /\]\(([^)\s]+)((?:\s+"[^"]*")?)\)/g,
      (_, href: string, title: string) => `](${shelf.resolve(doc, href)}${title})`,
    );
  // German readers get the English references too. There is no second version to fall behind.
  const own = shelf.docs.filter((d) => d.locale === locale);
  const listed = [
    ...own,
    ...(locale === 'de' ? shelf.docs.filter((d) => d.locale === 'en' && d.order >= 100) : []),
  ];
  const aside = (Object.keys(GROUPS.de) as Group[]).flatMap((group) => {
    const links = listed
      .filter((d) => d.group === group)
      .map((d) => ({ name: d.title, href: addressOf(d), current: d === doc }));
    return links.length > 0 ? [{ title: GROUPS[locale][group], links }] : [];
  });
  const order = own.filter((d) => d.group !== 'decisions' || doc.group === 'decisions');
  const index = order.indexOf(doc);
  const near = (d: Doc | undefined) => d && { name: d.title, href: addressOf(d) };
  const [before, after] = [near(order[index - 1]), near(order[index + 1])];
  return {
    locale,
    path: addressOf(doc),
    ...(twin ? { twin: addressOf(twin) } : {}),
    kind: 'doc',
    title: doc.long,
    description: doc.description,
    heading: doc.title,
    ...(doc.lead ? { lead: rewrite(doc.lead) } : {}),
    body: rewrite(doc.body),
    actions: [
      {
        name: locale === 'de' ? 'Diese Seite verbessern' : 'Improve this page',
        href: fileOnGitHub(doc.file).replace('/blob/', '/edit/'),
      },
    ],
    crumbs: doc.slug ? [{ name: t.docs, href: `/${locale}/docs` }] : [],
    ...(before ? { before } : {}),
    ...(after ? { after } : {}),
    share: library.share([`docs.${locale}`, `home.${locale}`], doc.title),
    data: [{ '@type': 'TechArticle', headline: doc.title, description: doc.description }],
    contents: true,
    aside,
  };
}
