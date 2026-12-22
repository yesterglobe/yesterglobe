import { formatYear, fromCivil, type Locale } from '@atlas/chronology';
import type { Manifest } from '@atlas/format';
import { atlasLink } from './library.ts';
import { escapeHtml, renderMarkdown } from './markdown.ts';
import type { Link, Page } from './page.ts';
import { correctionForm, LOCALES, REPOSITORY, TEXT } from './text.ts';

export interface Surroundings {
  origin: string;
  manifest: Manifest;
  /** Addresses of files, with a mark that changes when the file does. */
  file: (name: string) => string;
  /** Whether this server has a page about its operator. */
  legal: boolean;
  /** The script that brings the globe on the start page to life, if the app has been built. */
  globe: string | null;
}

const NAME = 'Yesterglobe';
const e = escapeHtml;
const link = ({ name, href }: Link, attributes = '') =>
  `<a href="${e(href)}"${/^https?:/.test(href) ? ' rel="noopener"' : ''}${attributes}>${e(name)}</a>`;

export function renderPage(page: Page, around: Surroundings): string {
  const { locale } = page;
  const t = TEXT[locale];
  const markdown = renderMarkdown(page.body, {
    drawing: (src) => page.maps?.get(src)?.() ?? null,
  });
  const inline = (text: string) =>
    renderMarkdown(text)
      .html.replace(/^<p>/, '')
      .replace(/<\/p>$/, '');
  const headings = markdown.headings.filter((h) => h.level === 2 || h.level === 3);
  const contents =
    page.contents && headings.length > 2
      ? `<nav class="contents" aria-label="${t.onThisPage}"><h2>${t.onThisPage}</h2><ul>${headings
          .map((h) => `<li class="l${h.level}"><a href="#${h.id}">${e(h.text)}</a></li>`)
          .join('')}</ul></nav>`
      : '';
  const aside = page.aside
    ? `<nav class="shelf" aria-label="${t.docs}"><details open><summary>${t.menu}</summary>${page.aside
        .map(
          (group) =>
            `<h2>${e(group.title)}</h2><ul>${group.links
              .map((l) => `<li>${link(l, l.current ? ' aria-current="page"' : '')}</li>`)
              .join('')}</ul>`,
        )
        .join('')}</details></nav>`
    : '';
  const near = [
    page.before && `<li class="before"><small>${t.before}</small>${link(page.before)}</li>`,
    page.after && `<li class="after"><small>${t.after}</small>${link(page.after)}</li>`,
  ].filter(Boolean);

  const main =
    page.html ??
    `${page.span ? ruler(around.manifest, locale, page.span) : ''}
<div class="page" data-kind="${page.kind}">
${aside}
<article>
<header>
${crumbs(page)}
<h1>${inline(page.heading)}</h1>
${page.meta ? `<p class="meta">${inline(page.meta)}</p>` : ''}
${page.lead ? `<p class="lead">${inline(page.lead)}</p>` : ''}
${actions(page)}
</header>
<div class="prose">
${page.kind === 'year' || (page.kind === 'list' && page.path.endsWith('/years')) ? yearForm(locale) : ''}
${markdown.html}
</div>
${near.length > 0 ? `<nav class="near" aria-label="${t.before} / ${t.after}"><ul>${near.join('')}</ul></nav>` : ''}
</article>
${contents}
</div>`;

  return `<!doctype html>
<html lang="${locale}">
<head>
${head(page, around)}
</head>
<body data-kind="${page.kind}">
<a class="skip" href="#content">${t.skip}</a>
${masthead(page)}
<main id="content">
${main}
</main>
${footer(page, around)}
</body>
</html>
`;
}

function head(page: Page, { origin, file, globe }: Surroundings): string {
  const { locale, share } = page;
  const url = origin + page.path;
  const image = share.src.startsWith('/') ? origin + share.src : share.src;
  // Long titles are cut off in search results, and the name of the site stands above them anyway.
  const short = page.title.length + NAME.length < 64;
  const title = page.title.includes(NAME) || !short ? page.title : `${page.title} | ${NAME}`;
  const twins = page.twin
    ? LOCALES.map((l) => [l, l === locale ? page.path : (page.twin as string)] as const)
    : [];
  const english = twins.find(([l]) => l === 'en')?.[1];
  const tags = [
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${e(title)}</title>`,
    `<meta name="description" content="${e(page.description)}">`,
    `<meta name="robots" content="${page.thin ? 'noindex, follow' : 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1'}">`,
    `<link rel="canonical" href="${e(url)}">`,
    ...twins.map(([l, path]) => `<link rel="alternate" hreflang="${l}" href="${origin}${path}">`),
    english ? `<link rel="alternate" hreflang="x-default" href="${origin}${english}">` : '',
    `<link rel="alternate" type="text/markdown" href="${origin}${markdownPath(page.path)}">`,
    `<meta property="og:site_name" content="${NAME}">`,
    `<meta property="og:type" content="${page.kind === 'record' || page.kind === 'story' || page.kind === 'doc' ? 'article' : 'website'}">`,
    `<meta property="og:locale" content="${locale === 'de' ? 'de_DE' : 'en_GB'}">`,
    page.twin
      ? `<meta property="og:locale:alternate" content="${locale === 'de' ? 'en_GB' : 'de_DE'}">`
      : '',
    `<meta property="og:title" content="${e(page.title)}">`,
    `<meta property="og:description" content="${e(page.description)}">`,
    `<meta property="og:url" content="${e(url)}">`,
    `<meta property="og:image" content="${e(image)}">`,
    ...(share.width && share.height
      ? [
          `<meta property="og:image:type" content="image/${share.src.includes('.png') ? 'png' : 'jpeg'}">`,
          `<meta property="og:image:width" content="${share.width}">`,
          `<meta property="og:image:height" content="${share.height}">`,
        ]
      : []),
    `<meta property="og:image:alt" content="${e(share.alt)}">`,
    `<meta name="twitter:card" content="${(share.width ?? 1200) > 600 ? 'summary_large_image' : 'summary'}">`,
    `<meta name="twitter:title" content="${e(page.title)}">`,
    `<meta name="twitter:description" content="${e(page.description)}">`,
    `<meta name="twitter:image" content="${e(image)}">`,
    `<meta name="twitter:image:alt" content="${e(share.alt)}">`,
    '<meta name="theme-color" content="#070b10">',
    '<link rel="icon" href="/icon.svg" type="image/svg+xml">',
    '<link rel="icon" href="/favicon.png" sizes="96x96" type="image/png">',
    '<link rel="apple-touch-icon" href="/touch-icon.png">',
    `<link rel="preload" href="${file('archivo.woff2')}" as="font" type="font/woff2" crossorigin>`,
    `<link rel="stylesheet" href="${file('site.css')}">`,
    page.kind === 'home' ? `<script src="${file('home.js')}" defer></script>` : '',
    page.kind === 'home' && globe ? `<link rel="globe" href="${globe}">` : '',
    `<script type="application/ld+json">${structured(page, origin, title)}</script>`,
  ];
  return tags.filter(Boolean).join('\n');
}

export const markdownPath = (path: string) =>
  path.endsWith('/') ? `${path}index.md` : `${path}.md`;

/** What the page says about itself, in the vocabulary that search engines share. */
function structured(page: Page, origin: string, title: string): string {
  const url = origin + page.path;
  const image = page.share.src.startsWith('/') ? origin + page.share.src : page.share.src;
  const publisher = { '@id': `${origin}/#organization` };
  const [first, ...more] = page.data;
  const trail = [
    { name: TEXT[page.locale].home, href: `/${page.locale}/` },
    ...page.crumbs,
    { name: page.heading.replace(/[*_`]/g, ''), href: page.path },
  ];
  const isArticle = /Article$/.test(String(first?.['@type']));
  const graph = [
    {
      '@type': 'Organization',
      '@id': `${origin}/#organization`,
      name: NAME,
      url: `${origin}/`,
      logo: { '@type': 'ImageObject', url: `${origin}/site/icon-512.png`, width: 512, height: 512 },
      sameAs: [REPOSITORY, 'https://github.com/yesterglobe'],
    },
    {
      '@type': 'WebSite',
      '@id': `${origin}/#website`,
      name: NAME,
      url: `${origin}/`,
      description: TEXT[page.locale].tagline,
      inLanguage: ['de', 'en'],
      publisher,
    },
    {
      '@id': `${url}#main`,
      url,
      inLanguage: page.locale,
      isPartOf: { '@id': `${origin}/#website` },
      publisher,
      ...(isArticle
        ? {
            author: { '@type': 'Organization', name: 'Yesterglobe contributors', url: REPOSITORY },
            mainEntityOfPage: url,
            license: 'https://creativecommons.org/licenses/by/4.0/',
            isAccessibleForFree: true,
          }
        : {}),
      image,
      ...(first ?? { '@type': 'WebPage', name: title, description: page.description }),
    },
    ...more,
    ...(page.kind === 'home'
      ? []
      : [
          {
            '@type': 'BreadcrumbList',
            itemListElement: trail.map((c, i) => ({
              '@type': 'ListItem',
              position: i + 1,
              name: c.name,
              item: c.href,
            })),
          },
        ]),
  ];
  return JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }, (_, value) =>
    typeof value === 'string' && /^\/(?!\/)/.test(value) ? origin + value : value,
  ).replace(/</g, '\\u003c');
}

function masthead(page: Page): string {
  const { locale } = page;
  const t = TEXT[locale];
  const items: Link[] = [
    { name: t.stories, href: `/${locale}/stories` },
    { name: t.topics, href: `/${locale}/topics` },
    { name: t.years, href: `/${locale}/years` },
    { name: t.data, href: `/${locale}/data` },
    { name: t.docs, href: `/${locale}/docs` },
  ];
  const current = (href: string) =>
    page.path === href || page.path.startsWith(`${href}/`) ? ' aria-current="true"' : '';
  const other = locale === 'de' ? 'en' : 'de';
  const nav = items.map((i) => `<li>${link(i, current(i.href))}</li>`).join('');
  const language = `<a class="language" href="${page.twin ?? `/${other}/`}" hreflang="${other}" lang="${other}">${t.otherLanguage}</a>`;
  return `<header class="masthead">
<a class="wordmark" href="/${locale}/"><img src="/icon.svg" width="28" height="28" alt="">${NAME}</a>
<nav class="wide" aria-label="${t.menu}"><ul>${nav}</ul></nav>
${language}
<a class="button" href="${atlasLink(locale)}">${t.openAtlas}</a>
<details class="narrow"><summary>${t.menu}</summary><ul>${nav}<li>${language}</li></ul></details>
</header>`;
}

function footer(page: Page, { legal }: Surroundings): string {
  const { locale } = page;
  const t = TEXT[locale];
  const columns: [string, Link[]][] = [
    [
      t.explore,
      [
        { name: t.openAtlas, href: atlasLink(locale) },
        { name: t.stories, href: `/${locale}/stories` },
        { name: t.topics, href: `/${locale}/topics` },
        { name: t.years, href: `/${locale}/years` },
      ],
    ],
    [
      t.data,
      [
        { name: t.data, href: `/${locale}/data` },
        { name: t.api, href: `/${locale}/docs/data-and-api` },
        { name: t.license, href: `${REPOSITORY}/blob/main/data/LICENSE.md` },
        { name: t.forAgents, href: '/llms.txt' },
      ],
    ],
    [
      t.project,
      [
        { name: t.docs, href: `/${locale}/docs` },
        { name: t.source, href: REPOSITORY },
        { name: t.report, href: correctionForm() },
        ...(legal ? [{ name: t.legal, href: `/legal?lang=${locale}` }] : []),
      ],
    ],
  ];
  return `<footer class="foot">
<div class="columns">${columns
    .map(
      ([title, links]) =>
        `<section><h2>${title}</h2><ul>${links.map((l) => `<li>${link(l)}</li>`).join('')}</ul></section>`,
    )
    .join('')}</div>
<p>${t.footer} ${link({ name: t.asMarkdown, href: markdownPath(page.path) })}</p>
</footer>`;
}

function crumbs(page: Page): string {
  if (page.crumbs.length === 0) return '';
  return `<nav class="crumbs" aria-label="${TEXT[page.locale].menu}"><ol>${page.crumbs
    .map((c) => `<li>${link(c)}</li>`)
    .join('')}</ol></nav>`;
}

function actions(page: Page): string {
  if (!page.actions?.length) return '';
  return `<p class="actions">${page.actions
    .map((a, i) => link(a, i === 0 && page.kind !== 'doc' ? ' class="button"' : ' class="quiet"'))
    .join('')}</p>`;
}

/** Works without a script: the server reads what was typed and answers with the right address. */
export function yearForm(locale: Locale): string {
  const [label, hint, go] =
    locale === 'de'
      ? ['Jahr', '1648 oder 44 v. Chr.', 'Karte zeigen']
      : ['Year', '1648 or 44 BCE', 'Show the map'];
  return `<form class="year" action="/${locale}/years" method="get" role="search">
<label for="year">${label}</label>
<input id="year" name="year" type="text" inputmode="text" autocomplete="off" required placeholder="${hint}">
<button class="button" type="submit">${go}</button>
</form>`;
}

/**
 * All of history on one line, with a needle where the page stands. The hills are what the atlas
 * knows: how many events there are at a time, and how important they were.
 */
export function ruler(
  { density, extent }: Manifest,
  locale: Locale,
  span?: { start: number; end: number },
): string {
  const [width, height] = [1200, 44];
  const { start } = extent;
  const end = Math.max(extent.end, fromCivil(2030));
  const x = (t: number) => ((Math.min(Math.max(t, start), end) - start) / (end - start)) * width;
  const step = (density.end - density.start) / density.counts.length;
  const bars = 300;
  const heights = new Array<number>(bars).fill(0);
  density.counts.forEach((count, i) => {
    const bar = Math.floor((x(density.start + (i + 0.5) * step) / width) * bars);
    if (bar < bars) heights[bar] = (heights[bar] ?? 0) + count;
  });
  const top = Math.sqrt(Math.max(...heights, 1));
  const hills = heights
    .map((h, i) => {
      const y = h === 0 ? 0 : 2 + (Math.sqrt(h) / top) * (height - 6);
      return h === 0 ? '' : `M${((i + 0.5) * width) / bars} ${height}v${-y.toFixed(1)}`;
    })
    .join('');
  const labels = [-2999, -1999, -999, 1, 1000, 2000].map((year) => {
    const at = (x(fromCivil(year)) / width) * 100;
    return `<li style="left:${at.toFixed(2)}%">${formatYear(year, locale)}</li>`;
  });
  const needle = span
    ? `<rect class="needle${x(span.end) - x(span.start) > 12 ? ' long' : ''}" x="${(x(span.start) - 1).toFixed(1)}" y="0" width="${Math.max(2.5, x(span.end) - x(span.start)).toFixed(1)}" height="${height}"/>`
    : `<rect class="needle" id="needle" data-start="${start}" data-end="${end}" x="-10" y="0" width="2.5" height="${height}"/>`;
  return `<div class="ruler" aria-hidden="true"><svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none"><path d="${hills}"/>${needle}</svg><ol>${labels.join('')}</ol></div>`;
}
