import type { Locale } from '@atlas/chronology';
import { formatYear } from '@atlas/chronology';
import { ruler, yearForm } from '../layout.ts';
import { atlasLink, type Library, tr } from '../library.ts';
import { escapeHtml as e, renderMarkdown } from '../markdown.ts';
import type { Page } from '../page.ts';
import { correctionForm, otherLocale, REPOSITORY, TEXT } from '../text.ts';
import { formatYears, yearToSlug } from '../time.ts';

interface Words {
  title: string;
  description: string;
  heading: string;
  lead: string;
  listen: string;
  free: string;
  globe: string;
  years: { heading: string; text: string; all: string };
  stories: { heading: string; text: string; read: string };
  shows: { heading: string; items: [string, string][]; frontAlt: string; mapAlt: string };
  topics: { heading: string; text: string };
  trust: { heading: string; text: string[]; more: string };
  open: { heading: string; text: string; more: string; code: string };
  join: {
    heading: string;
    text: string;
    items: [name: string, text: string, href: string][];
    more: string;
  };
  questions: { heading: string; items: [string, string][] };
}

interface Counts {
  states: string;
  periods: string;
  events: string;
  sources: string;
}

const YEARS_SHOWN = [-499, -43, 117, 800, 1279, 1492, 1648, 1789, 1914, 1939, 1945, 1989];

const WORDS: Record<Locale, (n: Counts) => Words> = {
  de: (n) => ({
    title: 'Yesterglobe: Interaktiver Geschichtsatlas der Welt',
    description:
      'Die Geschichte der Welt auf einem Globus: Staaten und Grenzen in jedem Jahr seit 3400 v. Chr., Kriege, Erfindungen und erzählte Geschichten. Kostenlos und offen.',
    heading: 'Die Geschichte der Welt, an jedem einzelnen Tag.',
    lead: 'Yesterglobe ist ein interaktiver Geschichtsatlas: ein Globus, eine Zeitleiste und jeder Moment dazwischen. Bewege die Zeit und sieh zu, wie Reiche entstehen, Grenzen wandern und Kriege die Karte neu zeichnen.',
    listen: 'Eine Geschichte anhören',
    free: 'Kostenlos, ohne Anmeldung, ohne Werbung.',
    globe: 'Ein Globus mit den Staaten vergangener Zeiten',
    years: {
      heading: 'Spring in ein Jahr',
      text: 'Wie sah die Welt aus, als …? Gib ein Jahr ein und du bekommst die passende Weltkarte.',
      all: 'Alle ausgewählten Jahre',
    },
    stories: {
      heading: 'Geschichten, die über die Karte laufen',
      text: 'Lehn dich zurück. Der Globus fliegt von Ort zu Ort, die Zeit läuft mit, und eine Stimme erzählt.',
      read: 'Text und Karten',
    },
    shows: {
      heading: 'Was du auf dem Globus siehst',
      items: [
        [
          'Grenzen in jedem Jahr',
          `Über ${n.states} Staaten und Reiche seit 3400 v. Chr. Für Europa von 1936 bis Januar 1945 sogar an jedem Tag.`,
        ],
        [
          'Fronten, die sich bewegen',
          'Aus Orten mit belegtem Datum berechnet: wann welche Stadt fiel, Tag für Tag, in Polen 1939 und im Westen 1940.',
        ],
        [
          'Ereignisse mit Quellen',
          `${n.events} Ereignisse haben wir selbst geschrieben und belegt. Jedes nennt seine Quellen und sagt, wie sicher die Angaben sind.`,
        ],
        [
          'Das Wetter von damals',
          'Wolken, Wind und Regen im September 1939 und im Mai 1940, berechnet aus alten Messungen des Luftdrucks.',
        ],
      ],
      frontAlt: 'Der Atlas zeigt die Front in Nordfrankreich im Mai 1940',
      mapAlt: 'Weltkarte mit den Staaten im Jahr 1279',
    },
    topics: {
      heading: 'Themen zum Einsteigen',
      text: 'Hier ist jedes Ereignis für den Atlas geschrieben und belegt. Es werden mehr.',
    },
    trust: {
      heading: 'Jede Angabe lässt sich nachprüfen',
      text: [
        `Hinter unseren Ereignissen stehen ${n.sources} Quellenangaben. Wo die Forschung uneins ist, nennen wir eine Spanne oder beide Seiten.`,
        'Der Atlas hat Grenzen, und die sollst du kennen: Alte Grenzen sind Rekonstruktionen. Frontlinien sind zwischen zwei belegten Orten geschätzt. Weitere Ereignisse haben wir aus Wikidata übernommen und nur mit Wikipedia verglichen. Im Atlas steht das jeweils dabei.',
      ],
      more: 'So arbeiten wir mit Quellen',
    },
    open: {
      heading: 'Offene Daten, offener Code',
      text: 'Lade die Daten herunter oder frage sie direkt ab. Alle Staatsgrenzen eines Jahres bekommst du mit einer einzigen Zeile, ohne Schlüssel und ohne Konto.',
      more: 'Daten und Lizenzen',
      code: `curl "https://yesterglobe.org/v1/borders?at=1648"`,
    },
    join: {
      heading: 'Mach mit',
      text: 'Du musst nicht programmieren können. Jedes Ereignis ist eine kleine Textdatei.',
      items: [
        ['Einen Fehler melden', 'Ein Formular genügt. Dauert zwei Minuten.', correctionForm()],
        [
          'Ein Ereignis hinzufügen',
          'Mit einer Vorlage und einer guten Quelle.',
          '/de/docs/add-event',
        ],
        ['Mitentwickeln', 'TypeScript, WebGL und ein klarer Aufbau.', '/de/docs/develop'],
      ],
      more: 'Alle Wege, mitzumachen',
    },
    questions: {
      heading: 'Häufige Fragen',
      items: [
        [
          'Was ist Yesterglobe?',
          'Ein interaktiver Atlas der Weltgeschichte im Browser. Er zeigt auf einem Globus, welche Staaten es zu einem Zeitpunkt gab und was damals geschah. Du kannst jeden Zeitpunkt von 3400 v. Chr. bis heute wählen und die Zeit ablaufen lassen.',
        ],
        [
          'Was kostet das?',
          'Nichts. Es gibt keine Anmeldung, keine Werbung und keine Cookies. Der Code und die Daten sind offen.',
        ],
        [
          'Wie genau sind die Grenzen?',
          'Für Europa von 1936 bis Januar 1945 sind sie auf den Tag genau. Für alle anderen Zeiten sind sie auf das Jahr genau und für einen Atlas im Maßstab der Welt gezeichnet. Grenzen vor der Neuzeit sind Rekonstruktionen. [Mehr dazu](/de/docs/sources).',
        ],
        [
          'Darf ich den Atlas im Unterricht zeigen?',
          'Ja. Du darfst auch Bilder und Texte daraus verwenden, wenn du „Yesterglobe, CC BY 4.0“ dazuschreibst. Für Bilder von Wikimedia Commons gilt die Lizenz, die am Bild steht. [Alles zu den Lizenzen](/de/data).',
        ],
        [
          'Schreibt hier eine KI?',
          'Unsere Texte entstehen auch mit Hilfe von KI. Die Regel dabei: Jede Angabe muss in einer Quelle stehen, die jemand öffnen kann, und die Quelle steht am Ereignis. Die Vorlesestimme ist künstlich.',
        ],
        [
          'Was ist anders als bei anderen Geschichtskarten?',
          'Die Daten gehören allen und lassen sich korrigieren. Zu jedem Ereignis stehen die Quellen dabei. Fronten bewegen sich Tag für Tag, und Geschichten führen dich durch die Karte.',
        ],
        [
          'Etwas stimmt nicht. Was tun?',
          `Melde es mit dem [Formular](${correctionForm()}) oder [ändere es selbst](/de/docs/correct). Die bessere Quelle gewinnt.`,
        ],
      ],
    },
  }),
  en: (n) => ({
    title: 'Yesterglobe: Interactive atlas of world history',
    description:
      'The history of the world on a globe: states and borders in every year since 3400 BCE, wars, inventions and narrated stories. Free and open source.',
    heading: 'The history of the world, on every single day.',
    lead: 'Yesterglobe is an interactive atlas of world history: a globe, a timeline and every moment in between. Move through time and watch empires rise, borders shift and wars redraw the map.',
    listen: 'Listen to a story',
    free: 'Free of charge, no account, no advertising.',
    globe: 'A globe with the states of past times',
    years: {
      heading: 'Jump to a year',
      text: 'What did the world look like when …? Type a year and get the world map for it.',
      all: 'All selected years',
    },
    stories: {
      heading: 'Stories that move across the map',
      text: 'Lean back. The globe flies from place to place, time runs along and a voice tells the story.',
      read: 'Text and maps',
    },
    shows: {
      heading: 'What you see on the globe',
      items: [
        [
          'Borders in every year',
          `More than ${n.states} states and empires since 3400 BCE. For Europe from 1936 to January 1945 even on every day.`,
        ],
        [
          'Front lines that move',
          'Computed from places with a documented date: when each town fell, day by day, in Poland in 1939 and in the west in 1940.',
        ],
        [
          'Events with sources',
          `We wrote and sourced ${n.events} events ourselves. Each names its sources and says how certain the facts are.`,
        ],
        [
          'The weather of the time',
          'Clouds, wind and rain in September 1939 and May 1940, computed from old measurements of air pressure.',
        ],
      ],
      frontAlt: 'The atlas shows the front in northern France in May 1940',
      mapAlt: 'World map with the states of the year 1279',
    },
    topics: {
      heading: 'Topics to start with',
      text: 'Every event here is written for the atlas and backed by sources. There will be more.',
    },
    trust: {
      heading: 'Every statement can be checked',
      text: [
        `Our events rest on ${n.sources} citations. Where historians disagree we give a range or name both sides.`,
        'The atlas has limits, and you should know them. Old borders are reconstructions. Front lines are estimated between two documented places. Further events were taken from Wikidata and compared with Wikipedia only. The atlas says so wherever it applies.',
      ],
      more: 'How we work with sources',
    },
    open: {
      heading: 'Open data, open source',
      text: 'Download the data or query it directly. One line gets you all state borders of a year, without a key and without an account.',
      more: 'Data and licences',
      code: `curl "https://yesterglobe.org/v1/borders?at=1648"`,
    },
    join: {
      heading: 'Take part',
      text: 'You do not need to program. Every event is one small text file.',
      items: [
        ['Report a mistake', 'A form is enough. It takes two minutes.', correctionForm()],
        ['Add an event', 'With a template and one good source.', '/en/docs/add-event'],
        ['Work on the code', 'TypeScript, WebGL and a clear structure.', '/en/docs/develop'],
      ],
      more: 'All ways to take part',
    },
    questions: {
      heading: 'Frequent questions',
      items: [
        [
          'What is Yesterglobe?',
          'An interactive atlas of world history in the browser. It shows on a globe which states existed at a moment and what happened then. You can choose any moment from 3400 BCE until today and let time run.',
        ],
        [
          'What does it cost?',
          'Nothing. There is no account, no advertising and no cookies. The code and the data are open.',
        ],
        [
          'How exact are the borders?',
          'For Europe from 1936 to January 1945 they are exact to the day. For all other times they are exact to the year and drawn for an atlas at the scale of the world. Borders before the modern era are reconstructions. [Read more](/en/docs/sources).',
        ],
        [
          'May I show the atlas in class?',
          'Yes. You may also use pictures and texts from it if you add “Yesterglobe, CC BY 4.0”. For pictures from Wikimedia Commons the licence next to the picture applies. [All about licences](/en/data).',
        ],
        [
          'Is this written by an AI?',
          'Our texts are written with the help of AI too. The rule: every statement has to be in a source that anyone can open, and the source is named with the event. The voice that reads aloud is artificial.',
        ],
        [
          'How is it different from other history maps?',
          'The data belongs to everyone and can be corrected. Every event names its sources. Front lines move day by day, and stories guide you across the map.',
        ],
        [
          'Something is wrong. What can I do?',
          `Report it with the [form](${correctionForm()}) or [change it yourself](/en/docs/correct). The better source wins.`,
        ],
      ],
    },
  }),
};

function count(library: Library, locale: Locale): Counts {
  const f = (n: number) => n.toLocaleString(locale);
  const events = [...library.entries.values()].filter((x) => x.path?.startsWith('events/'));
  const sources = [...library.entries.values()].reduce(
    (sum, x) => sum + citationsIn(x.detail.record),
    0,
  );
  return {
    states: f(1600),
    periods: f(library.manifest.counts.territories),
    events: f(events.length),
    sources: f(sources),
  };
}

/** Citations stand at the record itself and at single statements inside of it. */
function citationsIn(value: unknown): number {
  if (typeof value !== 'object' || value === null) return 0;
  return Object.entries(value).reduce(
    (sum, [key, inner]) =>
      sum + (key === 'sources' && Array.isArray(inner) ? inner.length : citationsIn(inner)),
    0,
  );
}

export function homePage(library: Library, locale: Locale): Page {
  const t = TEXT[locale];
  const w = WORDS[locale](count(library, locale));
  const stories = library.manifest.stories.flatMap((s) => library.entries.get(s.id) ?? []);
  const scene = (id: string) => `/site/scene-${id.replace(':', '-')}.jpg`;
  const first = stories[0];

  const html = `<section class="hero">
<div class="globe" id="globe"><img src="/site/globe.webp" width="1400" height="1400" alt="${e(w.globe)}" fetchpriority="high"></div>
<p class="moment" id="moment" aria-hidden="true"></p>
<div class="words">
<h1>${e(w.heading)}</h1>
<p class="lead">${e(w.lead)}</p>
<p class="actions"><a class="button" href="${atlasLink(locale)}">${t.openAtlas}</a>${
    first
      ? `<a class="quiet" href="${atlasLink(locale, { story: first.id })}">${e(w.listen)}</a>`
      : ''
  }</p>
<p class="free">${e(w.free)}</p>
</div>
</section>
<section class="jump">
${ruler(library.manifest, locale)}
<div class="inner"><div><h2>${e(w.years.heading)}</h2><p>${e(w.years.text)}</p></div>
${yearForm(locale)}
<ul class="years">${YEARS_SHOWN.map((y) => `<li><a href="/${locale}/years/${yearToSlug(y)}">${formatYear(y, locale)}</a></li>`).join('')}<li><a class="all" href="/${locale}/years">${e(w.years.all)}</a></li></ul></div>
</section>
<section class="stories"><div class="inner">
<h2>${e(w.stories.heading)}</h2><p class="intro">${e(w.stories.text)}</p>
<ul>${stories
    .map(({ detail, path, id }) => {
      const title = e(tr(detail.record.title, locale));
      const years = formatYears(detail.summary.start, detail.summary.end, locale);
      return `<li><a class="scene" href="${atlasLink(locale, { story: id })}"><img src="${scene(id)}" width="960" height="600" alt="" loading="lazy"><span class="play" aria-hidden="true"></span><h3>${title}</h3></a><p>${years} · <a href="/${locale}/${path}">${e(w.stories.read)}</a></p></li>`;
    })
    .join('')}</ul></div>
</section>
<section class="shows"><div class="inner">
<h2>${e(w.shows.heading)}</h2>
<dl>${w.shows.items.map(([k, v]) => `<div><dt>${e(k)}</dt><dd>${e(v)}</dd></div>`).join('')}</dl>
<div class="pictures"><a href="${atlasLink(locale, { story: 'ww2:how-france-fell' })}"><img src="/site/front.jpg" width="1280" height="800" alt="${e(w.shows.frontAlt)}" loading="lazy"></a><a href="/${locale}/years/1279"><img src="/${locale}/years/1279.svg" width="1200" height="546" alt="${e(w.shows.mapAlt)}" loading="lazy"></a></div>
</div></section>
<section class="topics"><div class="inner">
<h2>${e(w.topics.heading)}</h2><p class="intro">${e(w.topics.text)}</p>
<ul>${[...library.topics.keys()]
    .map((id) => {
      const d = library.dataset(id);
      return `<li><h3><a href="/${locale}/topics/${id}">${e(tr(d?.title, locale))}</a></h3><p>${e(tr(d?.description, locale))}</p></li>`;
    })
    .join('')}</ul>
</div></section>
<section class="trust"><div class="inner">
<h2>${e(w.trust.heading)}</h2><div>${w.trust.text.map((p) => `<p>${e(p)}</p>`).join('')}<p><a href="/${locale}/docs/sources">${e(w.trust.more)}</a></p></div>
</div></section>
<section class="open"><div class="inner">
<h2>${e(w.open.heading)}</h2><div><p>${e(w.open.text)}</p><pre tabindex="0"><code>${e(w.open.code)}</code></pre><p><a href="/${locale}/data">${e(w.open.more)}</a> · <a href="/${locale}/docs/data-and-api">${t.api}</a> · <a href="${REPOSITORY}">${t.source}</a></p></div>
</div></section>
<section class="join"><div class="inner">
<h2>${e(w.join.heading)}</h2><p class="intro">${e(w.join.text)}</p>
<ul>${w.join.items.map(([name, text, href]) => `<li><h3><a href="${e(href)}">${e(name)}</a></h3><p>${e(text)}</p></li>`).join('')}</ul>
<p><a href="/${locale}/docs">${e(w.join.more)}</a></p>
</div></section>
<section class="questions"><div class="inner">
<h2>${e(w.questions.heading)}</h2>
<div>${w.questions.items.map(([q, a]) => `<details><summary><h3>${e(q)}</h3></summary>${renderMarkdown(a).html}</details>`).join('')}</div>
</div></section>`;

  // The same in words, for everyone who does not see the page.
  const body = [
    `## ${w.shows.heading}`,
    w.shows.items.map(([k, v]) => `- **${k}**: ${v}`).join('\n'),
    `## ${t.stories}`,
    stories
      .map(
        (s) =>
          `- [${tr(s.detail.record.title, locale)}](/${locale}/${s.path}), ${formatYears(s.detail.summary.start, s.detail.summary.end, locale)}`,
      )
      .join('\n'),
    `## ${t.topics}`,
    [...library.topics.keys()]
      .map((id) => {
        const d = library.dataset(id);
        return `- [${tr(d?.title, locale)}](/${locale}/topics/${id}): ${tr(d?.description, locale)}`;
      })
      .join('\n'),
    `## ${t.years}`,
    `${w.years.text}\n\n${YEARS_SHOWN.map((y) => `- [${formatYear(y, locale)}](/${locale}/years/${yearToSlug(y)})`).join('\n')}`,
    `## ${w.trust.heading}`,
    ...w.trust.text,
    `[${w.trust.more}](/${locale}/docs/sources)`,
    `## ${w.open.heading}`,
    `${w.open.text}\n\n\`\`\`sh\n${w.open.code}\n\`\`\``,
    `[${w.open.more}](/${locale}/data) · [${t.api}](/${locale}/docs/data-and-api) · [${t.source}](${REPOSITORY})`,
    `## ${w.join.heading}`,
    w.join.text,
    w.join.items.map(([name, text, href]) => `- [${name}](${href}): ${text}`).join('\n'),
    `## ${w.questions.heading}`,
    ...w.questions.items.map(([q, a]) => `### ${q}\n\n${a}`),
  ].join('\n\n');

  return {
    locale,
    path: `/${locale}/`,
    twin: `/${otherLocale(locale)}/`,
    kind: 'home',
    title: w.title,
    description: w.description,
    heading: w.heading,
    lead: w.lead,
    body,
    html,
    actions: [{ name: t.openAtlas, href: atlasLink(locale) }],
    crumbs: [],
    share: library.share([`home.${locale}`], `Yesterglobe. ${w.heading}`),
    data: [
      {
        '@type': 'WebPage',
        name: w.title,
        description: w.description,
        mainEntity: { '@id': '/atlas#app' },
      },
      {
        '@type': 'WebApplication',
        '@id': '/atlas#app',
        name: 'Yesterglobe',
        url: '/atlas',
        description: w.description,
        applicationCategory: 'EducationalApplication',
        operatingSystem: 'Any',
        browserRequirements: 'WebGL 2',
        inLanguage: ['de', 'en'],
        isAccessibleForFree: true,
        offers: { '@type': 'Offer', price: 0, priceCurrency: 'EUR' },
        license: 'https://opensource.org/license/mit',
        about: { '@type': 'Thing', name: locale === 'de' ? 'Weltgeschichte' : 'World history' },
      },
      {
        '@type': 'FAQPage',
        mainEntity: w.questions.items.map(([name, text]) => ({
          '@type': 'Question',
          name,
          acceptedAnswer: { '@type': 'Answer', text: text.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1') },
        })),
      },
    ],
  };
}
