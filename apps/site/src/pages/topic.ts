import { type Locale, monthName, toCivil } from '@atlas/chronology';
import { type Entry, isStory, type Library, tr } from '../library.ts';
import { plain } from '../markdown.ts';
import { type Page, shorten } from '../page.ts';
import { otherLocale, TEXT } from '../text.ts';
import { formatSpan, yearsOf as yearsBetween } from '../time.ts';

const WORDS = {
  de: {
    heading: 'Themen',
    title: 'Themen: Rom, Zweiter Weltkrieg, Erfindungen und Entdeckungen',
    text: 'Zu diesen Themen haben wir jedes Ereignis selbst geschrieben und mit Quellen belegt. Weitere kommen dazu, und du kannst dabei helfen.',
    description:
      'Das alte Rom, der Überfall auf Polen 1939, der Krieg im Westen 1940 und die großen Erfindungen: jedes Ereignis mit Karte, Datum, Ort und Quellen.',
    count: (n: number) => `${n} Ereignisse mit Quellen`,
    all: 'Alle Ereignisse in der Reihenfolge der Zeit',
    story: 'Die Geschichte dazu',
    help: 'Etwas fehlt oder stimmt nicht?',
    helpText: (l: string) =>
      `Die Daten sind offen. [So korrigierst du etwas](/${l}/docs/correct), [so fügst du ein Ereignis hinzu](/${l}/docs/add-event).`,
    download: 'Alle Daten zu diesem Thema herunterladen',
    pageTitle: (title: string, years: string) => `${title}: Karte und Zeitleiste, ${years}`,
    century: (n: number, before: boolean) => `${n}. Jahrhundert${before ? ' v. Chr.' : ''}`,
  },
  en: {
    heading: 'Topics',
    title: 'Topics: Rome, the Second World War, inventions and discoveries',
    text: 'On these topics we wrote every event ourselves and backed it with sources. More will follow, and you can help.',
    description:
      'Ancient Rome, the invasion of Poland in 1939, the war in the west in 1940 and the great inventions: every event with a map, date, place and sources.',
    count: (n: number) => `${n} events with sources`,
    all: 'All events in the order of time',
    story: 'The story about it',
    help: 'Something missing or wrong?',
    helpText: (l: string) =>
      `The data is open. [How to correct something](/${l}/docs/correct), [how to add an event](/${l}/docs/add-event).`,
    download: 'Download all data on this topic',
    pageTitle: (title: string, years: string) => `${title}: map and timeline, ${years}`,
    century: (n: number, before: boolean) => `${n}${ordinal(n)} century${before ? ' BCE' : ''}`,
  },
};
const ordinal = (n: number) =>
  n % 100 > 10 && n % 100 < 14 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');

const eventsOf = (entries: Entry[]) =>
  entries.filter(
    (e) => e.path?.startsWith('events/') && !e.detail.record.kind.includes('movement'),
  );

function yearsOf(entries: Entry[], locale: Locale): string {
  const events = eventsOf(entries).toSorted(
    (a, b) => a.detail.summary.start - b.detail.summary.start,
  );
  // When things began, because some of them went on long after the topic is over.
  const [first, last] = [events[0], events.at(-1)].map((e) => e?.detail);
  if (!first || !last) return '';
  const [start, end] = [first.summary.start, last.summary.start + 0.02];
  return yearsBetween({ start: first.time.start, end: last.time.start }, { start, end }, locale);
}

export function topicPage(library: Library, id: string, locale: Locale): Page | null {
  const entries = library.topics.get(id);
  const dataset = library.dataset(id);
  if (!entries || !dataset) return null;
  const t = TEXT[locale];
  const w = WORDS[locale];
  const title = tr(dataset.title, locale);
  const events = eventsOf(entries);
  const years = yearsOf(entries, locale);
  const stories = entries.filter((e) => isStory(e.detail.record));
  const body: string[] = [];
  for (const { detail, path } of stories) {
    const { record } = detail;
    const steps = record.components.story?.steps ?? [];
    body.push(
      `## ${w.story}`,
      `**[${plain(tr(record.title, locale))}](/${locale}/${path})**\n\n${plain(shorten(tr(record.summary, locale) || tr(steps[0]?.text, locale), 280))}`,
    );
  }
  body.push(`## ${w.all}`);
  let last = '';
  for (const { detail, path } of events) {
    const { record, time, summary } = detail;
    const heading = groupOf(id, summary.start, locale);
    if (heading !== last) body.push(`### ${heading}`);
    last = heading;
    const text = tr(record.summary, locale);
    body.push(
      `**[${plain(tr(record.title, locale))}](/${locale}/${path})** · ${formatSpan(time, locale)}${text ? `: ${plain(text)}` : ''}`,
    );
  }
  body.push(
    `## ${w.help}`,
    w.helpText(locale),
    `[${w.download}](/${locale}/data/${id}) (${dataset.license})`,
  );
  const description = shorten(tr(dataset.description, locale));
  return {
    locale,
    path: `/${locale}/topics/${id}`,
    twin: `/${otherLocale(locale)}/topics/${id}`,
    kind: 'list',
    title: w.pageTitle(title, years),
    description,
    heading: title,
    meta: `${years} · ${w.count(events.length)}`,
    lead: plain(tr(dataset.description, locale)),
    body: body.join('\n\n'),
    crumbs: [{ name: t.topics, href: `/${locale}/topics` }],
    span: {
      start: Math.min(...events.map((e) => e.detail.summary.start)),
      end: Math.max(...events.map((e) => e.detail.summary.end)),
    },
    share: library.share([`topic-${id}.${locale}`, `home.${locale}`], title),
    data: [
      {
        '@type': 'CollectionPage',
        name: title,
        description,
        mainEntity: {
          '@type': 'ItemList',
          numberOfItems: events.length,
          itemListElement: events.map((e, i) => ({
            '@type': 'ListItem',
            position: i + 1,
            name: tr(e.detail.record.title, locale),
            url: `/${locale}/${e.path}`,
          })),
        },
      },
    ],
    contents: true,
  };
}

/** Months for a war, centuries for everything longer. */
function groupOf(dataset: string, t: number, locale: Locale): string {
  const { year, month } = toCivil(t);
  if (dataset.startsWith('ww2')) return `${monthName(month, locale)} ${year}`;
  const before = year <= 0;
  const n = Math.ceil((before ? 1 - year : year) / 100);
  return WORDS[locale].century(n, before);
}

export function topicList(library: Library, locale: Locale): Page {
  const w = WORDS[locale];
  const body = [...library.topics].map(([id, entries]) => {
    const dataset = library.dataset(id);
    return [
      `## [${plain(tr(dataset?.title, locale))}](/${locale}/topics/${id})`,
      `**${yearsOf(entries, locale)}** · ${w.count(eventsOf(entries).length)}`,
      plain(tr(dataset?.description, locale)),
    ].join('\n\n');
  });
  return {
    locale,
    path: `/${locale}/topics`,
    twin: `/${otherLocale(locale)}/topics`,
    kind: 'list',
    title: w.title,
    description: w.description,
    heading: w.heading,
    lead: w.text,
    body: body.join('\n\n'),
    crumbs: [],
    share: library.share([`home.${locale}`], w.heading),
    data: [{ '@type': 'CollectionPage', name: w.heading, description: w.description }],
  };
}
