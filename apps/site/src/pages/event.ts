import { formatYear, type Locale } from '@atlas/chronology';
import { type CitationInput, type LonLat, type RecordDetail, Scene } from '@atlas/format';
import { atlasLink, type Entry, type Library, tr } from '../library.ts';
import type { MapExtras } from '../map.ts';
import { address, plain } from '../markdown.ts';
import { knownName, searchTitles } from '../names.ts';
import { type Page, shorten } from '../page.ts';
import { correctionForm, fileOnGitHub, otherLocale, TEXT } from '../text.ts';
import { formatSpan, isoSpan, withoutClock, yearsOf, yearToSlug } from '../time.ts';
import { yearsToFind } from '../years.ts';

export function eventPage(library: Library, entry: Entry, locale: Locale): Page {
  const { detail } = entry;
  const { record, time, dataset } = detail;
  const t = TEXT[locale];
  const { narrative, media, metrics, parties, place } = record.components;
  const path = `/${locale}/${entry.path}`;
  const title = tr(record.title, locale);
  const known = knownName(record, locale);
  const when = formatSpan(time, locale);
  const where = tr(place?.name, locale);
  // The text goes on where the summary ends, so both are needed.
  const story = tr(narrative?.body, locale);
  const summary = tr(record.summary, locale);
  const lead = story && summary;
  const moment = time.start.earliest;
  const body: string[] = [];
  const maps = new Map<string, () => string>();

  const centre = detail.summary.at;
  if (centre) {
    const caption = mapCaption(library, moment, when, locale);
    const draw = library.map(path, (m) =>
      m.around(centre, reach(library, dataset.id), moment, locale, caption, extras(record)),
    );
    if (draw) {
      maps.set(`${path}.svg`, draw);
      body.push(`![${plain(caption)}](${path}.svg "${mapCredit(library, moment, locale)}")`);
    }
  }
  body.push(paragraphs(story || summary));
  if (narrative?.significance) body.push(plain(tr(narrative.significance, locale)));
  if (narrative?.note) body.push(`> ${plain(tr(narrative.note, locale))}`);

  if (centre) {
    const src = `${path}/1.svg`;
    const { fire, eruption } = Scene.safeParse(record.components['x-scene']).data ?? {};
    // A fire begins somewhere at the edge of what it takes.
    const burnt = fire && { centre: middle(fire.places), reach: 1.3 };
    const view = eruption ? null : (burnt ?? { centre, reach: 0.42 });
    const caption = eruption ? t.finds : fire ? t.burnt : t.houses;
    const key = eruption ? t.eachFound : fire ? t.dayByDay : t.stroke;
    const quarter = library.quarter(src, record, view, null, locale, caption);
    if (quarter) {
      maps.set(src, quarter.draw);
      body.push(`![${plain(caption)}](${src} "${key} ${quarter.note}")`);
    }
  }

  const picture = media?.find((m) => m.type === 'image');
  if (picture) {
    const credit = `${t.photo}: ${picture.credit}, ${picture.license}`.replace(/"/g, "'");
    body.push(
      `![${plain(tr(picture.caption, locale))}](/v1/media/${address(encodeURIComponent(picture.commons))}?w=960 "${credit}")`,
    );
  }

  if (parties?.length) {
    body.push(
      `## ${t.parties}`,
      parties
        .map((p) => `- ${plain(library.actor(p.actor, moment, locale))}: ${t.roles[p.role]}`)
        .join('\n'),
    );
  }
  if (metrics?.length) {
    const rows = metrics.map((m) => {
      const of = m.of ? ` (${plain(library.actor(m.of, moment, locale))})` : '';
      const note = m.note ? plain(tr(m.note, locale)) : '';
      return `| ${t.measures[m.measure]}${of} | ${amount(m, locale)} | ${note} |`;
    });
    body.push(`## ${t.numbers}`, `| | | |\n| --- | --- | --- |\n${rows.join('\n')}`);
  }

  const context = [related(library, detail, locale), yearLink(library, detail, locale)]
    .filter(Boolean)
    .join('\n\n');
  if (context) body.push(`## ${t.context}`, context);
  body.push(`## ${t.sources}`, citations(detail, locale));
  body.push(`## ${t.aboutRecord}`, about(detail, locale));

  const topic = library.topics.get(dataset.id) ?? [];
  const pages = topic.filter((e) => e.path?.startsWith('events/'));
  const index = pages.indexOf(entry);
  const near = (e: Entry | undefined) =>
    e && { name: tr(e.detail.record.title, locale), href: `/${locale}/${e.path}` };
  const [before, after] = [near(pages[index - 1]), near(pages[index + 1])];
  const kind = library.kind(record.kind, locale);
  const description = searchText(record, `${title}, ${when}.`, locale);

  return {
    locale,
    path,
    twin: `/${otherLocale(locale)}/${entry.path}`,
    kind: 'record',
    title: titleOf(searchTitles(title, known), time, detail.summary, locale),
    description,
    heading: title,
    meta: [`**${kind}**`, plain(known ?? ''), when, plain(where)].filter(Boolean).join(' · '),
    ...(lead ? { lead: plain(lead) } : {}),
    body: body.join('\n\n'),
    actions: [
      { name: t.showInAtlas, href: atlasLink(locale, { r: record.id }) },
      { name: t.report, href: correctionForm(record.id) },
    ],
    crumbs: [
      { name: t.topics, href: `/${locale}/topics` },
      { name: tr(dataset.title, locale), href: `/${locale}/topics/${dataset.id}` },
    ],
    ...(before ? { before } : {}),
    ...(after ? { after } : {}),
    span: { start: moment, end: detail.summary.end },
    // Commons gives us no measures, and wrong ones would be worse than none.
    share: picture
      ? {
          src: `/photo/${record.id.replace(':', '/')}`,
          alt: tr(picture.caption, locale),
        }
      : library.share(
          [`topic-${dataset.id}.${locale}`, `home.${locale}`],
          tr(dataset.title, locale),
        ),
    data: [article(detail, locale, title, known, description)],
    thin: entry.thin,
    maps,
  };
}

/**
 * What stands below the title in a search result: what happened, and after it why it matters, as far
 * as there is room. Name and date already stand above. Only a text of a few words needs them again.
 */
export function searchText(
  { summary, components: { narrative } }: Pick<RecordDetail['record'], 'summary' | 'components'>,
  name: string,
  locale: Locale,
): string {
  const [opening = ''] = tr(narrative?.body, locale).split(/\n\s*\n/);
  const told = [tr(summary, locale) || opening, tr(narrative?.significance, locale)]
    .filter(Boolean)
    .join(' ');
  return shorten(told.length < 60 ? `${name} ${told}` : told);
}

/** Search results show about 60 characters. The name comes first, then as much of the date as fits. */
function titleOf(
  names: string[],
  time: RecordDetail['time'],
  summary: RecordDetail['summary'],
  locale: Locale,
): string {
  const days = formatSpan(withoutClock(time), locale);
  const years = yearsOf(time, summary, locale);
  const titles = names.flatMap((name) => [`${name} (${days})`, `${name} (${years})`]);
  return titles.find((title) => title.length <= 66) ?? titles.at(-1) ?? '';
}

function article(
  { record, time, summary, dataset, sources }: RecordDetail,
  locale: Locale,
  title: string,
  known: string | null,
  description: string,
) {
  const { links } = record;
  const same = sameThing(links, locale);
  return {
    '@type': 'Article',
    headline: title,
    description,
    articleSection: tr(dataset.title, locale),
    temporalCoverage: isoSpan(time),
    about: {
      '@type': 'Thing',
      name: title,
      ...(known ? { alternateName: known } : {}),
      ...(same.length > 0 ? { sameAs: same } : {}),
    },
    ...(summary.at
      ? {
          contentLocation: {
            '@type': 'Place',
            ...(record.components.place?.name
              ? { name: tr(record.components.place.name, locale) }
              : {}),
            geo: {
              '@type': 'GeoCoordinates',
              latitude: summary.at[1],
              longitude: summary.at[0],
            },
          },
        }
      : {}),
    citation: (record.sources ?? []).flatMap((s) => {
      const known = s.source ? sources[s.source] : undefined;
      const name = s.title ?? known?.title;
      const url = s.url ?? known?.url;
      return name ? [{ '@type': 'CreativeWork', name, ...(url ? { url } : {}) }] : [];
    }),
  };
}

/**
 * Addresses of the same thing elsewhere. Without a Wikidata id the article is only about something close,
 * such as the person who gave a speech, and saying more would be wrong.
 */
export function sameThing(links: RecordDetail['record']['links'], locale: Locale): string[] {
  if (!links?.wikidata) return [];
  const article = links.wikipedia?.[locale];
  return [
    `https://www.wikidata.org/wiki/${links.wikidata}`,
    ...(article ? [wikipediaLink(locale, article)] : []),
  ];
}

export const wikipediaLink = (locale: Locale, title: string) =>
  `https://${locale}.wikipedia.org/wiki/${address(encodeURIComponent(title.replaceAll(' ', '_')))}`;

/** Kilometres to either side. A battle needs its region, an invention its continent. */
export function reach(library: Library, dataset: string): number {
  const box = library.dataset(dataset)?.scope.bbox;
  if (!box) return 2400;
  const [west, south, east, north] = box;
  const width = (east - west) * 111 * Math.cos((((south + north) / 2) * Math.PI) / 180);
  return Math.round(width / 4);
}

function extras(record: RecordDetail['record']): MapExtras {
  const { place, track, advance } = record.components;
  return {
    at: place?.at,
    ...(track ? { tracks: [track.path.map((p) => p.at as LonLat)] } : {}),
    ...(advance ? { places: advance.anchors.map((p) => p.at as LonLat) } : {}),
  };
}

export function mapCaption(library: Library, t: number, when: string, locale: Locale): string {
  const has = library.borders?.at(t).length;
  if (locale === 'de') return has ? `Karte mit den Staatsgrenzen: ${when}` : `Karte: ${when}`;
  return has ? `Map with state borders: ${when}` : `Map: ${when}`;
}

/** Everyone whose borders are on the map. */
export function mapCredit(library: Library, t: number, locale: Locale): string {
  const used = new Set(library.borders?.at(t).map((h) => h.entity.dataset));
  const names = [...used].flatMap((id) => {
    const d = library.dataset(id);
    return d ? [`${d.attribution} (${d.license})`] : [];
  });
  return `${names.length ? `${TEXT[locale].mapCredit}: ${names.join(', ')}. ` : ''}${TEXT[locale].coast}`;
}

export const paragraphs = (text: string) =>
  text
    .split(/\n\s*\n/)
    .map((p) => plain(p.trim()))
    .join('\n\n');

export function amount(
  m: { low?: number | undefined; best?: number | undefined; high?: number | undefined },
  locale: Locale,
): string {
  const f = (n: number) => n.toLocaleString(locale);
  if (m.low !== undefined && m.high !== undefined && m.low !== m.high)
    return `${f(m.low)} – ${f(m.high)}`;
  return f(m.best ?? m.high ?? m.low ?? 0);
}

function related(library: Library, detail: RecordDetail, locale: Locale): string {
  const t = TEXT[locale];
  const groups = new Map<string, string[]>();
  for (const { type, direction, record } of detail.related.toSorted(
    (a, b) => a.record.start - b.record.start,
  )) {
    const words = t.relations[type]?.[direction === 'out' ? 0 : 1];
    if (!words) continue;
    const path = library.entries.get(record.id)?.path;
    const name = plain(tr(record.title, locale));
    const item = path ? `[${name}](/${locale}/${path})` : name;
    groups.set(words, [...(groups.get(words) ?? []), item]);
  }
  return [...groups]
    .map(([words, items]) => `**${words}**\n\n${items.map((i) => `- ${i}`).join('\n')}`)
    .join('\n\n');
}

/** From one event to everything else in its year, if there is enough to see. */
function yearLink(library: Library, { time }: RecordDetail, locale: Locale): string {
  const { year } = time.start.civil;
  if (!yearsToFind(library).includes(year)) return '';
  const name = TEXT[locale].thatYear(formatYear(year, locale));
  return `[${name}](/${locale}/years/${yearToSlug(year)})`;
}

export function citation(s: CitationInput, sources: RecordDetail['sources']): string {
  const known = s.source ? sources[s.source] : undefined;
  const url = s.url ?? known?.url;
  const title = plain(s.title ?? known?.title ?? url ?? '');
  const authors = known?.authors.length ? `${plain(known.authors.join(', '))}: ` : '';
  const year = known?.year ? ` (${known.year})` : '';
  const locator = s.locator ? `, ${plain(s.locator)}` : '';
  return `${authors}${url ? `[${title}](${address(url)})` : title}${year}${locator}`;
}

/** The sources of the whole record first, then those of single statements, each only once. */
function citations(detail: RecordDetail, locale: Locale): string {
  const { record, sources } = detail;
  const { narrative, metrics } = record.components;
  const all = [
    ...(record.sources ?? []),
    ...(narrative?.sources ?? []),
    ...(metrics?.flatMap((m) => m.sources ?? []) ?? []),
  ].map((s) => citation(s, sources));
  const wikipedia = record.links?.wikipedia?.[locale];
  const more = wikipedia
    ? `\n\n${TEXT[locale].readMore}: [${TEXT[locale].wikipedia}](${wikipediaLink(locale, wikipedia)})`
    : '';
  return `${[...new Set(all)].map((c, i) => `${i + 1}. ${c}`).join('\n')}${more}`;
}

function about({ record, dataset, file, summary }: RecordDetail, locale: Locale): string {
  const t = TEXT[locale];
  return [
    `- ${t.confidence[summary.confidence]}. ${t.curated}`,
    `- ${t.dataset}: [${plain(tr(dataset.title, locale))}](/${locale}/data/${dataset.id}), ${dataset.license}`,
    `- ${t.id}: \`${record.id}\``,
    `- [${t.editFile}](${fileOnGitHub(file)})`,
    `- [${t.asJson}](/v1/records/${record.id})`,
  ].join('\n');
}

/** The middle of all places. */
function middle(places: readonly { at: LonLat }[]): LonLat {
  const half = (axis: 0 | 1) => {
    const all = places.map(({ at }) => at[axis]);
    return (Math.min(...all) + Math.max(...all)) / 2;
  };
  return [half(0), half(1)];
}
