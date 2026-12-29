import { formatYear, fromCivil, type Locale } from '@atlas/chronology';
import type { RecordSummary } from '@atlas/format';
import { atlasLink, type Library, tr } from '../library.ts';
import { plain } from '../markdown.ts';
import { type Link, type Page, shorten } from '../page.ts';
import { otherLocale, TEXT } from '../text.ts';
import { formatYears, isoYear, yearToSlug } from '../time.ts';
import { ENOUGH, yearsToFind } from '../years.ts';
import { mapCredit, wikipediaLink } from './event.ts';

export const FIRST_YEAR = -3399;
/** The last year of which the atlas tells. Borders stay after the last year of their source. */
export const LAST_YEAR = 2026;

const WORDS = {
  de: {
    title: (y: string) => `Weltkarte ${y}: Staaten, Grenzen und Ereignisse`,
    heading: (y: string) => `Die Welt im Jahr ${y}`,
    description: (y: string, n: number, names: string) =>
      `Historische Weltkarte für das Jahr ${y}: ${n} Staaten und Reiche, darunter ${names}. Mit Grenzen, Ereignissen der Zeit und Quellen.`,
    told: (y: string, n: number, names: string) =>
      `Weltkarte für das Jahr ${y} mit ${n} Staaten und Reichen. Was damals geschah: ${names}`,
    empty: (y: string) => `Historische Weltkarte für das Jahr ${y}.`,
    lead: (y: string, n: number, names: string) =>
      `Für das Jahr ${y} kennt der Atlas ${n === 1 ? 'einen Staat' : `${n} Staaten und Reiche`}. Auf der Karte am größten: ${names}.`,
    none: 'Für dieses Jahr enthält der Datensatz keine Staaten.',
    map: (y: string) => `Weltkarte mit den Staatsgrenzen im Jahr ${y}`,
    states: 'Staaten und Reiche',
    statesText:
      'Geordnet nach der Größe auf der Karte. Die Jahre sagen, wie lange genau diese Grenzen galten.',
    more: (n: number) => `und ${n} weitere`,
    events: 'Was in dieser Zeit geschah',
    eventsText: (from: string, to: string) =>
      from === to ? `Ereignisse im Jahr ${from}.` : `Ereignisse zwischen ${from} und ${to}.`,
    imported: 'Aus Wikidata übernommen, nur mit Wikipedia verglichen',
    precise: 'Wie genau ist diese Karte?',
    preciseText: (l: string) =>
      `Grenzen vor der Neuzeit sind Rekonstruktionen. Wo die Karte leer ist, lebten Menschen, aber der Datensatz verzeichnet dort keinen Staat. Kolonialreiche fasst er in größeren Einheiten zusammen. [Mehr über Quellen und Unsicherheit](/${l}/docs/sources).`,
    data: (y: string) => `Die Grenzen als GeoJSON: [/v1/borders?at=${y}](/v1/borders?at=${y})`,
    list: 'Die Welt in einzelnen Jahren',
    listTitle: 'Historische Weltkarten: die Welt in jedem Jahr seit 3400 v. Chr.',
    listText:
      'Wähle ein Jahr und sieh auf einer Karte, welche Staaten es gab und was damals geschah. Es geht mit jedem Jahr von 3400 v. Chr. bis heute.',
    listDescription:
      'Weltkarten für jedes Jahr von 3400 v. Chr. bis heute: Wer herrschte wo? Mit Staatsgrenzen, Ereignissen und Quellen, von den ersten Reichen bis zum Ende des Kalten Krieges.',
    groups: [
      [1, 'Vor unserer Zeit'],
      [1000, 'Das erste Jahrtausend'],
      [1500, '1000 bis 1499'],
      [1800, '1500 bis 1799'],
      [1900, 'Das 19. Jahrhundert'],
      [Infinity, 'Seit 1900'],
    ] as const,
    line: (n: number, names: string) => `${n} Staaten, darunter ${names}`,
  },
  en: {
    title: (y: string) => `World map ${y}: states, borders and events`,
    heading: (y: string) => `The world in the year ${y}`,
    description: (y: string, n: number, names: string) =>
      `Historical world map for the year ${y}: ${n} states and empires, among them ${names}. With borders, events of the time and sources.`,
    told: (y: string, n: number, names: string) =>
      `World map for the year ${y} with ${n} states and empires. What happened then: ${names}`,
    empty: (y: string) => `Historical world map for the year ${y}.`,
    lead: (y: string, n: number, names: string) =>
      `For the year ${y} the atlas knows ${n === 1 ? 'one state' : `${n} states and empires`}. Largest on the map: ${names}.`,
    none: 'The dataset has no states for this year.',
    map: (y: string) => `World map with state borders in the year ${y}`,
    states: 'States and empires',
    statesText:
      'In the order of their size on the map. The years say how long exactly these borders lasted.',
    more: (n: number) => `and ${n} more`,
    events: 'What happened around that time',
    eventsText: (from: string, to: string) =>
      from === to ? `Events in ${from}.` : `Events between ${from} and ${to}.`,
    imported: 'Taken from Wikidata, compared with Wikipedia only',
    precise: 'How exact is this map?',
    preciseText: (l: string) =>
      `Borders before the modern era are reconstructions. Where the map is empty people lived too, but the dataset records no state there. It groups colonial empires into larger units. [More about sources and uncertainty](/${l}/docs/sources).`,
    data: (y: string) => `The borders as GeoJSON: [/v1/borders?at=${y}](/v1/borders?at=${y})`,
    list: 'The world in single years',
    listTitle: 'Historical world maps: the world in every year since 3400 BCE',
    listText:
      'Choose a year and see on a map which states existed and what happened then. It works for every year from 3400 BCE until today.',
    listDescription:
      'World maps for every year from 3400 BCE until today: who ruled where? With state borders, events and sources, from the first empires to the end of the Cold War.',
    groups: [
      [1, 'Before the common era'],
      [1000, 'The first millennium'],
      [1500, '1000 to 1499'],
      [1800, '1500 to 1799'],
      [1900, 'The 19th century'],
      [Infinity, 'Since 1900'],
    ] as const,
    line: (n: number, names: string) => `${n} states, among them ${names}`,
  },
};

/** Names of everyone who held land, the largest first. A state in two datasets counts once. */
function statesOf(library: Library, year: number, locale: Locale) {
  const seen = new Map<string, { name: string; from: number; to: number }>();
  for (const { entity, from, to } of library.borders?.at(middle(year)) ?? []) {
    const name = tr(entity.name, locale);
    if (!seen.has(name)) seen.set(name, { name, from, to });
  }
  return [...seen.values()];
}
const middle = (year: number) => fromCivil(year, 7, 1);

export function yearPage(library: Library, year: number, locale: Locale): Page {
  const t = TEXT[locale];
  const w = WORDS[locale];
  const y = formatYear(year, locale);
  const path = `/${locale}/years/${yearToSlug(year)}`;
  const states = statesOf(library, year, locale);
  const first = (n: number) => states.slice(0, n).map((s) => s.name);
  const maps = new Map<string, () => string>();
  const body: string[] = [];
  const draw = library.map(path, (m) => m.world(middle(year), locale, w.map(y)));
  if (draw) {
    maps.set(`${path}.svg`, draw);
    body.push(`![${w.map(y)}](${path}.svg "${mapCredit(library, middle(year), locale)}")`);
  }

  const { events, from, to } = eventsAround(library, year);
  if (events.length > 0) {
    const own = events.filter((e) => library.entries.get(e.id)?.path);
    const taken = events.filter((e) => !library.entries.has(e.id));
    body.push(`## ${w.events}`, w.eventsText(formatYear(from, locale), formatYear(to, locale)));
    if (own.length > 0) body.push(own.map((e) => eventLine(library, e, locale)).join('\n'));
    if (taken.length > 0)
      body.push(`**${w.imported}**`, taken.map((e) => eventLine(library, e, locale)).join('\n'));
  }
  if (states.length > 0) {
    const shown = states.slice(0, 60);
    const more = states.length - shown.length;
    body.push(
      `## ${w.states}`,
      w.statesText,
      [
        ...shown.map((s) => `- ${plain(s.name)} (${formatYears(s.from, s.to, locale)})`),
        ...(more > 0 ? [`- ${w.more(more)}`] : []),
      ].join('\n'),
    );
  }
  body.push(`## ${w.precise}`, w.preciseText(locale), w.data(isoYear(year)));

  const years = yearsToFind(library);
  const near = (other: number | undefined): Link | undefined =>
    other === undefined
      ? undefined
      : { name: formatYear(other, locale), href: `/${locale}/years/${yearToSlug(other)}` };
  const before = near(years.findLast((other) => other < year));
  const after = near(years.find((other) => other > year));
  return {
    locale,
    path,
    twin: `/${otherLocale(locale)}/years/${yearToSlug(year)}`,
    kind: 'year',
    title: w.title(y),
    description: descriptionOf(library, year, states, locale),
    heading: w.heading(y),
    lead: states.length > 0 ? plain(w.lead(y, states.length, list(first(4), locale))) : w.none,
    body: body.join('\n\n'),
    actions: [
      {
        name: t.showInAtlas,
        href: atlasLink(locale, { t: isoYear(year), s: '36500', at: '25,20,1.6' }),
      },
    ],
    crumbs: [{ name: t.years, href: `/${locale}/years` }],
    ...(before ? { before } : {}),
    ...(after ? { after } : {}),
    span: { start: fromCivil(year), end: fromCivil(year + 1) },
    share: library.share(
      [`year-${yearToSlug(year)}.${locale}`, `years.${locale}`, `home.${locale}`],
      w.map(y),
    ),
    data: [
      {
        '@type': 'WebPage',
        '@id': `${path}#map`,
        name: w.heading(y),
        temporalCoverage: isoYear(year),
        about: first(8).map((name) => ({ '@type': 'Thing', name })),
      },
    ],
    thin: !years.includes(year),
    maps,
  };
}

/** The borders of two years in a row are nearly the same. What happened tells them apart. */
function descriptionOf(
  library: Library,
  year: number,
  states: { name: string }[],
  locale: Locale,
): string {
  const w = WORDS[locale];
  const y = formatYear(year, locale);
  if (states.length === 0) return w.empty(y);
  const events = (library.years.get(year) ?? []).map((e) => tr(e.detail.record.title, locale));
  // As many as there is room for, but at least two.
  for (let n = Math.min(events.length, 4); n >= ENOUGH; n--) {
    const told = w.told(y, states.length, events.slice(0, n).join(' · '));
    if (told.length <= 158 || n === ENOUGH) return shorten(told);
  }
  const largest = states.slice(0, 2).map((s) => s.name);
  return w.description(y, states.length, list(largest, locale));
}

function eventLine(library: Library, e: RecordSummary, locale: Locale): string {
  const name = plain(tr(e.title, locale));
  const path = library.entries.get(e.id)?.path;
  const when = formatYears(e.start, e.end, locale);
  if (path) return `- ${when}: [${name}](/${locale}/${path})`;
  const article = library.store.record(e.id)?.record.links?.wikipedia?.[locale];
  return `- ${when}: ${article ? `[${name}](${wikipediaLink(locale, article)})` : name}`;
}

/** Widens the search until there is enough to tell. The further back, the less is known. */
export function eventsAround(library: Pick<Library, 'store'>, year: number) {
  let found: RecordSummary[] = [];
  let [from, to] = [year, year];
  for (const reach of [0, 2, 5, 10, 25, 50]) {
    [from, to] = [year - reach, Math.min(year + reach, LAST_YEAR)];
    found = library.store
      .window({ from: fromCivil(from), to: fromCivil(to + 1), minSalience: 2, limit: 400 })
      // A state that existed for centuries is no event, and neither is a war that began long before.
      .filter((e) => !/^(actor|story|operation)/.test(e.kind) && e.start >= fromCivil(from));
    if (found.length >= 10) break;
  }
  const best = found
    .toSorted(
      (a, b) =>
        b.salience - a.salience ||
        Number(b.has.includes('narrative')) - Number(a.has.includes('narrative')),
    )
    .slice(0, 24)
    .sort((a, b) => a.start - b.start);
  return { events: best, from, to };
}

function list(names: string[], locale: Locale): string {
  return new Intl.ListFormat(locale, { type: 'conjunction' }).format(names);
}

export function yearList(library: Library, locale: Locale): Page {
  const w = WORDS[locale];
  const groups = new Map<string, string[]>();
  for (const year of yearsToFind(library)) {
    const own = (library.years.get(year) ?? []).slice(0, 2);
    const states = statesOf(library, year, locale);
    const line =
      own.length >= ENOUGH
        ? own.map((e) => tr(e.detail.record.title, locale)).join(' · ')
        : w.line(
            states.length,
            list(
              states.slice(0, 3).map((s) => s.name),
              locale,
            ),
          );
    const group = w.groups.find(([until]) => year < until)?.[1] ?? '';
    const item = `- **[${formatYear(year, locale)}](/${locale}/years/${yearToSlug(year)})**: ${plain(line)}`;
    groups.set(group, [...(groups.get(group) ?? []), item]);
  }
  return {
    locale,
    path: `/${locale}/years`,
    twin: `/${otherLocale(locale)}/years`,
    kind: 'list',
    title: w.listTitle,
    description: w.listDescription,
    heading: w.list,
    lead: w.listText,
    body: [...groups].map(([name, items]) => `## ${name}\n\n${items.join('\n')}`).join('\n\n'),
    crumbs: [],
    share: library.share([`years.${locale}`, `home.${locale}`], w.list),
    data: [{ '@type': 'CollectionPage', name: w.list, description: w.listDescription }],
  };
}
