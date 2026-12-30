import { type Locale, parseSpan, type SpanInput } from '@atlas/chronology';
import { atlasLink, type Entry, type Library, tr } from '../library.ts';
import { plain } from '../markdown.ts';
import { type Page, shorten } from '../page.ts';
import { correctionForm, otherLocale, TEXT } from '../text.ts';
import { formatSpan, toIso, yearsOf } from '../time.ts';
import { citation, mapCredit } from './event.ts';

const WORDS = {
  de: {
    list: 'Geschichten zum Ansehen, Anhören und Lesen',
    listTitle: 'Erzählte Geschichte: Rom und der Zweite Weltkrieg auf der Karte',
    listText:
      'Eine Geschichte führt dich durch Zeit und Raum. Im Atlas läuft dabei die Karte mit, und eine Stimme liest vor. Hier steht derselbe Text zum Lesen.',
    listDescription:
      'Geführte Geschichten auf einer bewegten Karte: Aufstieg und Fall Roms, der Überfall auf Polen 1939, der Krieg im Westen 1940. Zum Ansehen, Anhören und Lesen.',
    parts: (n: number) => `${n} Abschnitte`,
    minutes: (n: number) => `etwa ${n} Minuten`,
    map: 'Karte',
    of: 'Zum Ereignis',
    title: (title: string, years: string) => `${title} (${years}): Geschichte mit Karten`,
  },
  en: {
    list: 'Stories to watch, hear and read',
    listTitle: 'History told on a map: Rome and the Second World War',
    listText:
      'A story guides you through time and space. In the atlas the map moves along and a voice reads aloud. Here is the same text to read.',
    listDescription:
      'Guided stories on a moving map: the rise and fall of Rome, the invasion of Poland in 1939, the war in the west in 1940. To watch, hear and read.',
    parts: (n: number) => `${n} parts`,
    minutes: (n: number) => `about ${n} minutes`,
    map: 'Map',
    of: 'About this event',
    title: (title: string, years: string) => `${title} (${years}): a story in maps`,
  },
};

/** From this zoom on a story looks at streets. */
const QUARTER = 11;
/** What the marks on such a map stand for. */
const KEYS = { outbreak: 'stroke', fire: 'dayByDay', eruption: 'eachFound' } as const;

/** How much closer the camera of a scene comes than a view can say. */
const closerOf = (library: Library, id: string) =>
  library.manifest.assets.find((a) => a.id === `scene-${id.replace(':', '-')}`)?.closer ?? 0;

const storiesOf = (library: Library) =>
  library.manifest.stories.flatMap((s) => library.entries.get(s.id) ?? []);

export function storyPage(library: Library, entry: Entry, locale: Locale): Page {
  const { record, time, summary, dataset, sources } = entry.detail;
  const t = TEXT[locale];
  const w = WORDS[locale];
  const path = `/${locale}/${entry.path}`;
  const steps = record.components.story?.steps ?? [];
  const title = tr(record.title, locale);
  const years = yearsOf(time, summary, locale);
  const maps = new Map<string, () => string>();
  const body = steps.map((step, i) => {
    const span = parseSpan(step.time as SpanInput);
    const when = formatSpan(span, locale);
    // The end of a step is what it leads to, and that is what a still picture should show.
    const { earliest, latest } = span.end ?? span.start;
    const moment = latest - Math.min(1, latest - earliest);
    const src = `${path}/${i + 1}.svg`;
    const caption = `${w.map}: ${tr(step.heading, locale)}, ${when}`;
    const focus = step.focus ? library.entries.get(step.focus) : undefined;
    const at = focus?.detail.summary.at ?? undefined;
    // A globe of 512 pixels at zoom 0, seen on a screen of 1440 pixels.
    const reach = Math.min(5200, (40075 * 1440) / (512 * 2 ** step.view.zoom) / 2.6);
    // So close a map of states would be one empty area.
    const quarter =
      focus && step.view.zoom > QUARTER
        ? library.quarter(
            src,
            focus.detail.record,
            {
              centre: step.view.center,
              reach: reach / 2 ** closerOf(library, focus.id),
              ways: step.layers?.includes('ways') ?? false,
            },
            moment,
            locale,
            caption,
          )
        : null;
    const draw =
      quarter?.draw ??
      library.map(src, (m) => m.around(step.view.center, reach, moment, locale, caption, { at }));
    const credit = quarter
      ? `${TEXT[locale][KEYS[quarter.what]]} ${quarter.note}`
      : mapCredit(library, moment, locale);
    if (draw) maps.set(src, draw);
    return [
      `## ${plain(tr(step.heading, locale))}`,
      `**${when}**`,
      tr(step.text, locale)
        .split(/\n\s*\n/)
        .map((p) => plain(p))
        .join('\n\n'),
      focus?.path
        ? `${w.of}: [${plain(tr(focus.detail.record.title, locale))}](/${locale}/${focus.path})`
        : '',
      draw ? `![${plain(caption)}](${src} "${credit}")` : '',
    ]
      .filter(Boolean)
      .join('\n\n');
  });
  const cited = [...new Set((record.sources ?? []).map((s) => citation(s, sources)))];
  if (cited.length > 0)
    body.push(`## ${t.sources}\n\n${cited.map((c, i) => `${i + 1}. ${c}`).join('\n')}`);

  const lead = tr(record.summary, locale);
  // The voices say about 130 words a minute, with the flights in between.
  const words = steps.reduce((sum, s) => sum + tr(s.text, locale).split(/\s+/).length, 0);
  const minutes = Math.round(words / 130);
  const all = storiesOf(library);
  const index = all.indexOf(entry);
  const near = (e: Entry | undefined) =>
    e && { name: tr(e.detail.record.title, locale), href: `/${locale}/${e.path}` };
  const [before, after] = [near(all[index - 1]), near(all[index + 1])];
  const description = shorten(`${lead || tr(steps[0]?.text, locale)}`);

  return {
    locale,
    path,
    twin: `/${otherLocale(locale)}/${entry.path}`,
    kind: 'story',
    title: w.title(title, years),
    description,
    heading: title,
    meta: [years, w.parts(steps.length), ...(minutes > 1 ? [w.minutes(minutes)] : [])].join(' · '),
    ...(lead ? { lead: plain(lead) } : {}),
    body: body.join('\n\n'),
    actions: [
      { name: t.listen, href: atlasLink(locale, { story: record.id }) },
      { name: t.report, href: correctionForm(record.id) },
    ],
    crumbs: [{ name: t.stories, href: `/${locale}/stories` }],
    ...(before ? { before } : {}),
    ...(after ? { after } : {}),
    span: { start: summary.start, end: summary.end },
    share: library.share(
      [`story-${record.id.replace(':', '-')}.${locale}`, `home.${locale}`],
      title,
    ),
    data: [
      {
        '@type': 'Article',
        headline: title,
        description,
        articleSection: tr(dataset.title, locale),
        temporalCoverage: `${toIso(time.start.earliest)}/${toIso(summary.end - 1)}`,
        learningResourceType: locale === 'de' ? 'Geführte Geschichte mit Karten' : 'Story in maps',
        hasPart: steps.map((s) => ({ '@type': 'WebPageElement', name: tr(s.heading, locale) })),
      },
    ],
    maps,
    contents: true,
  };
}

export function storyList(library: Library, locale: Locale): Page {
  const t = TEXT[locale];
  const w = WORDS[locale];
  const all = storiesOf(library);
  const body = all.map(({ detail, path }) => {
    const { record, time, summary } = detail;
    const steps = record.components.story?.steps ?? [];
    return [
      `## [${plain(tr(record.title, locale))}](/${locale}/${path})`,
      `**${yearsOf(time, summary, locale)}** · ${w.parts(steps.length)}`,
      plain(tr(record.summary, locale) || shorten(tr(steps[0]?.text, locale), 260)),
      `![${plain(tr(record.title, locale))}](/site/scene-${record.id.replace(':', '-')}.jpg)`,
      `[${t.listen}](${atlasLink(locale, { story: record.id })})`,
    ].join('\n\n');
  });
  return {
    locale,
    path: `/${locale}/stories`,
    twin: `/${otherLocale(locale)}/stories`,
    kind: 'list',
    title: w.listTitle,
    description: w.listDescription,
    heading: w.list,
    lead: w.listText,
    body: body.join('\n\n'),
    crumbs: [],
    share: library.share([`stories.${locale}`, `home.${locale}`], t.stories),
    data: [
      {
        '@type': 'CollectionPage',
        name: w.list,
        hasPart: all.map((e) => ({
          '@type': 'Article',
          headline: tr(e.detail.record.title, locale),
          url: `/${locale}/${e.path}`,
        })),
      },
    ],
  };
}
