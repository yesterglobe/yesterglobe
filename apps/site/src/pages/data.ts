import { type Locale, parseSpan, type SpanInput } from '@atlas/chronology';
import { type Library, tr } from '../library.ts';
import { plain } from '../markdown.ts';
import { type Page, shorten } from '../page.ts';
import { fileOnGitHub, otherLocale, TEXT } from '../text.ts';
import { formatSpan, toIso } from '../time.ts';

const WORDS = {
  de: {
    title: 'Offene Daten zur Weltgeschichte: Grenzen, Ereignisse, Fronten',
    heading: 'Offene Daten zur Weltgeschichte',
    text: 'Alles, was du im Atlas siehst, entsteht aus offenen Datensätzen. Du darfst sie herunterladen, verändern und in eigenen Projekten verwenden, auch in kommerziellen. Nenne dabei die Quelle.',
    description:
      'Historische Staatsgrenzen seit 3400 v. Chr., Ereignisse mit Quellen, Frontverläufe und Wetter als JSON, GeoJSON und CSV. Kostenlos, mit freien Lizenzen und ohne Anmeldung.',
    own: 'Von uns geschrieben',
    taken: 'Von anderen Projekten übernommen',
    fast: 'In einer Minute ausprobiert',
    fastText: (l: string) =>
      `Diese Anfrage liefert alle Staatsgrenzen des Jahres 1648 als GeoJSON. Ein Schlüssel oder ein Konto ist nicht nötig. Alle Anfragen erklärt [die Seite über Daten und API](/${l}/docs/data-and-api).`,
    records: (n: number) => `${n} Einträge`,
    period: 'Zeitraum',
    licence: 'Lizenz',
    credit: 'Urheber',
    size: 'Umfang',
    origin: 'Herkunft',
    curated: 'Für den Atlas geschrieben und mit Quellen belegt',
    imported: 'Automatisch übernommen',
    download: 'Herunterladen',
    json: 'JSON: alle Angaben, so wie sie geschrieben wurden',
    geojson: 'GeoJSON: Orte für Karten und Geoinformationssysteme',
    csv: 'CSV: eine Zeile je Eintrag, für Tabellen',
    bordersApi: 'Grenzen für jedes beliebige Datum',
    raw: 'Die Dateien auf GitHub',
    cite: 'So nennst du die Quelle',
    citeText: (name: string, title: string, license: string, url: string) =>
      `> ${name}: ${title}. ${license}. ${url}`,
    format: 'Aufbau',
    formatText: (l: string) =>
      `Wie ein Eintrag aufgebaut ist, steht in der [Beschreibung des Datenformats](/en/docs/data-format). Fehler kannst du [selbst korrigieren](/${l}/docs/correct).`,
    home: 'Website des Projekts',
    pageTitle: (title: string) => `${title}: Datensatz zum Herunterladen`,
    see: 'Zum Lesen aufbereitet',
  },
  en: {
    title: 'Open data on world history: borders, events, front lines',
    heading: 'Open data on world history',
    text: 'Everything you see in the atlas is made from open datasets. You may download them, change them and use them in projects of your own, commercial ones included. Name the source when you do.',
    description:
      'Historical state borders since 3400 BCE, events with sources, front lines and weather as JSON, GeoJSON and CSV. Free of charge, under open licences, without an account.',
    own: 'Written by us',
    taken: 'Taken over from other projects',
    fast: 'Try it in a minute',
    fastText: (l: string) =>
      `This request returns all state borders of the year 1648 as GeoJSON. It needs no key and no account. All requests are explained [on the page about data and the API](/${l}/docs/data-and-api).`,
    records: (n: number) => `${n} entries`,
    period: 'Period',
    licence: 'Licence',
    credit: 'Made by',
    size: 'Size',
    origin: 'Origin',
    curated: 'Written for the atlas and backed by sources',
    imported: 'Imported automatically',
    download: 'Download',
    json: 'JSON: everything, just as it was written',
    geojson: 'GeoJSON: places, for maps and GIS software',
    csv: 'CSV: one line per entry, for spreadsheets',
    bordersApi: 'Borders for any date you like',
    raw: 'The files on GitHub',
    cite: 'How to name the source',
    citeText: (name: string, title: string, license: string, url: string) =>
      `> ${name}: ${title}. ${license}. ${url}`,
    format: 'Structure',
    formatText: (l: string) =>
      `The [description of the data format](/en/docs/data-format) explains how an entry is built. You can [correct mistakes yourself](/${l}/docs/correct).`,
    home: 'Website of the project',
    pageTitle: (title: string) => `${title}: dataset to download`,
    see: 'Prepared for reading',
  },
};

const LICENSES: Record<string, string> = {
  'CC-BY-4.0': 'https://creativecommons.org/licenses/by/4.0/',
  'CC0-1.0': 'https://creativecommons.org/publicdomain/zero/1.0/',
};

type Dataset = Library['manifest']['datasets'][number];

/** What of a dataset can be downloaded, by its ending. */
function downloads(library: Library, dataset: Dataset, locale: Locale) {
  const w = WORDS[locale];
  if (library.store.documents(dataset.id).length > 0)
    return [
      { name: w.json, href: `/v1/datasets/${dataset.id}.json`, type: 'application/json' },
      { name: w.geojson, href: `/v1/datasets/${dataset.id}.geojson`, type: 'application/geo+json' },
      { name: w.csv, href: `/v1/datasets/${dataset.id}.csv`, type: 'text/csv' },
    ];
  if (dataset.id.startsWith('borders'))
    return [{ name: w.bordersApi, href: '/v1/borders?at=1648', type: 'application/geo+json' }];
  return [];
}

/** In the form that Google Dataset Search reads. */
export function describeDataset(library: Library, dataset: Dataset, locale: Locale) {
  const { start, end } = parseSpan(dataset.scope.time as SpanInput);
  const box = dataset.scope.bbox;
  const description = tr(dataset.description, locale);
  return {
    '@type': 'Dataset',
    '@id': `/${locale}/data/${dataset.id}#dataset`,
    name: tr(dataset.title, locale),
    // At least fifty characters are asked for.
    description: `${description} ${WORDS[locale].formatText(locale).replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')}`,
    url: `/${locale}/data/${dataset.id}`,
    identifier: dataset.id,
    license: LICENSES[dataset.license] ?? dataset.license,
    isAccessibleForFree: true,
    inLanguage: ['de', 'en'],
    temporalCoverage: `${toIso(start.earliest)}/${end ? toIso(end.latest - 1) : '..'}`,
    ...(box
      ? {
          spatialCoverage: {
            '@type': 'Place',
            geo: { '@type': 'GeoShape', box: `${box[1]} ${box[0]} ${box[3]} ${box[2]}` },
          },
        }
      : {}),
    creator: {
      '@type': 'Organization',
      name: dataset.attribution,
      ...(dataset.homepage ? { url: dataset.homepage } : {}),
    },
    ...(dataset.homepage ? { isBasedOn: dataset.homepage } : {}),
    distribution: downloads(library, dataset, locale).map((d) => ({
      '@type': 'DataDownload',
      encodingFormat: d.type,
      contentUrl: d.href,
    })),
  };
}

export function datasetPage(library: Library, id: string, locale: Locale): Page | null {
  const dataset = library.dataset(id);
  if (!dataset) return null;
  const t = TEXT[locale];
  const w = WORDS[locale];
  const title = tr(dataset.title, locale);
  const count = library.store.documents(id).length;
  const files = downloads(library, dataset, locale);
  const facts: [string, string][] = [
    [w.period, formatSpan(parseSpan(dataset.scope.time as SpanInput), locale)],
    ...(count > 0 ? ([[w.size, w.records(count)]] as [string, string][]) : []),
    [
      w.licence,
      LICENSES[dataset.license]
        ? `[${dataset.license}](${LICENSES[dataset.license]})`
        : dataset.license,
    ],
    [w.credit, plain(dataset.attribution)],
    [w.origin, dataset.origin === 'curated' ? w.curated : w.imported],
  ];
  const body = [
    `| | |\n| --- | --- |\n${facts.map(([k, v]) => `| ${k} | ${v} |`).join('\n')}`,
    ...(library.topics.has(id) ? [`${w.see}: [${plain(title)}](/${locale}/topics/${id})`] : []),
    `## ${w.download}`,
    [
      ...files.map((f) => `- [${f.name}](${f.href})`),
      `- [${w.raw}](${fileOnGitHub(`data/datasets/${id}`).replace('/blob/', '/tree/')})`,
      ...(dataset.homepage ? [`- [${w.home}](${dataset.homepage})`] : []),
    ].join('\n'),
    `## ${w.format}`,
    w.formatText(locale),
    `## ${w.cite}`,
    w.citeText(
      plain(dataset.attribution),
      plain(title),
      dataset.license,
      dataset.homepage ?? `https://yesterglobe.org/${locale}/data/${id}`,
    ),
  ];
  return {
    locale,
    path: `/${locale}/data/${id}`,
    twin: `/${otherLocale(locale)}/data/${id}`,
    kind: 'list',
    title: w.pageTitle(title),
    description: shorten(`${tr(dataset.description, locale)} ${dataset.license}.`),
    heading: title,
    lead: plain(tr(dataset.description, locale)),
    body: body.join('\n\n'),
    crumbs: [{ name: t.data, href: `/${locale}/data` }],
    share: library.share([`topic-${id}.${locale}`, `home.${locale}`], title),
    data: [describeDataset(library, dataset, locale)],
  };
}

export function dataPage(library: Library, locale: Locale): Page {
  const w = WORDS[locale];
  const { datasets } = library.manifest;
  const section = (origin: string) =>
    datasets
      .filter((d) => d.origin === origin)
      .map((d) => {
        const count = library.store.documents(d.id).length;
        const facts = [
          formatSpan(parseSpan(d.scope.time as SpanInput), locale),
          ...(count > 0 ? [w.records(count)] : []),
          d.license,
        ];
        return `### [${plain(tr(d.title, locale))}](/${locale}/data/${d.id})\n\n${plain(tr(d.description, locale))}\n\n${plain(facts.join(' · '))}`;
      })
      .join('\n\n');
  const body = [
    `## ${w.fast}`,
    '```sh\ncurl "https://yesterglobe.org/v1/borders?at=1648"\n```',
    w.fastText(locale),
    `## ${w.own}`,
    section('curated'),
    `## ${w.taken}`,
    section('imported'),
  ];
  return {
    locale,
    path: `/${locale}/data`,
    twin: `/${otherLocale(locale)}/data`,
    kind: 'list',
    title: w.title,
    description: w.description,
    heading: w.heading,
    lead: w.text,
    body: body.join('\n\n'),
    crumbs: [],
    share: library.share([`home.${locale}`], w.heading),
    data: [
      {
        '@type': 'DataCatalog',
        name: w.heading,
        description: w.description,
        isAccessibleForFree: true,
        dataset: datasets.map((d) => ({ '@id': `/${locale}/data/${d.id}#dataset` })),
      },
    ],
    contents: true,
  };
}
