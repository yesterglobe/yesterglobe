import { existsSync, readFileSync } from 'node:fs';
import type { Locale } from '@atlas/chronology';

/**
 * Who runs this server. Kept in a file next to the server, never in the repository.
 * Either the address and an email are given here, or a website that states them.
 */
export interface Operator {
  name: string;
  /** Street, town and country, one line each. */
  address?: string[];
  email?: string;
  phone?: string;
  website?: string;
  /** Name and address of the company the server stands at. */
  host?: string;
}

/** Without a file the atlas runs without the page. A broken file stops the start, so that someone notices. */
export function readOperator(file: string | undefined): Operator | null {
  if (!file) return null;
  if (!existsSync(file)) {
    console.warn(`${file} is missing, so there is no page with legal notice and privacy`);
    return null;
  }
  const given = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
  const text = (value: unknown) => typeof value === 'string' && value.trim() !== '';
  const { address, website } = given;
  for (const key of website === undefined ? ['name', 'address', 'email'] : ['name'])
    if (given[key] === undefined) throw new Error(`${file}: "${key}" is missing`);
  if (
    address !== undefined &&
    !(Array.isArray(address) && address.length > 0 && address.every(text))
  )
    throw new Error(`${file}: "address" must be a list of lines`);
  for (const key of ['name', 'email', 'phone', 'website', 'host'])
    if (given[key] !== undefined && !text(given[key]))
      throw new Error(`${file}: "${key}" must be text`);
  if (website !== undefined && !String(website).startsWith('https://'))
    throw new Error(`${file}: "website" must start with https://`);
  return given as unknown as Operator;
}

/**
 * Legal notice and privacy as a page of its own, readable without scripts and WebGL. What it says
 * about data is true for the app and for the setup in deploy/. Whoever runs it differently, for
 * example with a log of visitors, has to change the text.
 */
export function legalPage(operator: Operator, locale: Locale): string {
  const { title, back, other, body } = PAGES[locale](operator);
  const html = body
    .map(([heading, ...lines]) => `<h2>${heading}</h2>${lines.map((l) => `<p>${l}</p>`).join('')}`)
    .join('\n');
  return `<!doctype html>
<html lang="${locale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${title} · Yesterglobe</title>
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<style>
body { max-width: 40rem; margin: 0 auto; padding: 2rem 1.25rem 4rem; background: #0a0e13; color: #d8d2c4;
  font: 1.0625rem/1.6 system-ui, sans-serif; }
h1, h2, a { color: #f3efe6; }
h1 { font-size: 2rem; line-height: 1.2; }
h2 { margin: 2rem 0 0.25rem; font-size: 1.125rem; }
p { margin: 0 0 0.75rem; }
nav { display: flex; justify-content: space-between; }
</style>
</head>
<body>
<nav><a href="/">${back}</a><a href="/legal?lang=${locale === 'de' ? 'en' : 'de'}" hreflang="${locale === 'de' ? 'en' : 'de'}">${other}</a></nav>
<h1>${title}</h1>
${html}
</body>
</html>
`;
}

type Section = [heading: string, ...paragraphs: string[]];
interface Page {
  title: string;
  back: string;
  other: string;
  body: Section[];
}

const PAGES: Record<Locale, (operator: Operator) => Page> = {
  de: (o) => ({
    title: 'Impressum und Datenschutz',
    back: 'Zum Atlas',
    other: 'English',
    body: [
      [o.address ? 'Angaben nach § 5 DDG' : 'Betreiber', who(o)],
      ['Kontakt', contact(o, 'E-Mail', 'Telefon', 'Website')],
      ...(o.address
        ? ([
            [
              'Verantwortlich für den Inhalt nach § 18 Abs. 2 MStV',
              `${safe(o.name)}, Anschrift wie oben`,
            ],
          ] satisfies Section[])
        : []),
      [
        'Datenschutz in Kürze',
        'Keine Cookies, keine Statistik, keine Werbung. Dein Browser spricht nur mit diesem Server. Verantwortlich für die Daten ist die oben genannte Person.',
      ],
      [
        'Wenn du den Atlas öffnest',
        'Dein Browser schickt deine IP-Adresse, die gewünschte Adresse und Angaben über sich selbst. Ohne sie kann der Server nicht antworten. Er speichert sie nicht.',
        'Rechtsgrundlage ist Art. 6 Abs. 1 lit. f DSGVO. Das berechtigte Interesse ist, dir die Seite zu zeigen.',
      ],
      ...(o.host
        ? ([
            [
              'Wo der Server steht',
              `Bei ${safe(o.host)}. Das Unternehmen verarbeitet die Daten in unserem Auftrag.`,
            ],
          ] satisfies Section[])
        : []),
      [
        'Was dein Browser sich merkt',
        'Nur, ob Geschichten vorgelesen werden sollen, und das erst, wenn du es ein- oder ausschaltest. Die Angabe bleibt in deinem Browser (localStorage) und wird nicht übertragen. Sie ist nötig, damit deine Wahl gilt (§ 25 Abs. 2 Nr. 2 TDDDG).',
      ],
      [
        'Bilder, Texte und Karten von anderen',
        'Bilder von Wikimedia Commons, Texte aus Wikipedia und Höhendaten holt unser Server und gibt sie weiter. Diese Dienste erfahren nichts von deinem Besuch. Folgst du einem Link auf eine andere Seite, gelten deren Regeln.',
      ],
      ...(o.email
        ? ([
            [
              'Wenn du uns schreibst',
              'Deine Angaben verwenden wir nur, um dir zu antworten, und löschen sie, wenn sie nicht mehr gebraucht werden (Art. 6 Abs. 1 lit. f DSGVO).',
            ],
          ] satisfies Section[])
        : []),
      [
        'Deine Rechte',
        'Du kannst Auskunft, Berichtigung, Löschung und Einschränkung der Verarbeitung verlangen und ihr widersprechen (Art. 15 bis 21 DSGVO). Du kannst dich außerdem bei einer Datenschutzbehörde beschweren (Art. 77 DSGVO).',
      ],
    ],
  }),
  en: (o) => ({
    title: 'Legal notice and privacy',
    back: 'To the atlas',
    other: 'Deutsch',
    body: [
      [o.address ? 'Information under § 5 DDG (German law)' : 'Operator', who(o)],
      ['Contact', contact(o, 'Email', 'Phone', 'Website')],
      ...(o.address
        ? ([
            [
              'Responsible for the content under § 18 (2) MStV',
              `${safe(o.name)}, address as above`,
            ],
          ] satisfies Section[])
        : []),
      [
        'Privacy in short',
        'No cookies, no statistics, no advertising. Your browser talks to this server only. The person named above is responsible for the data.',
      ],
      [
        'When you open the atlas',
        'Your browser sends your IP address, the address you asked for and details about itself. The server cannot answer without them. It does not store them.',
        'The legal basis is Art. 6 (1) (f) GDPR. The legitimate interest is to show you the page.',
      ],
      ...(o.host
        ? ([
            [
              'Where the server stands',
              `At ${safe(o.host)}. The company processes the data on our behalf.`,
            ],
          ] satisfies Section[])
        : []),
      [
        'What your browser remembers',
        'Only whether stories should be read aloud, and only once you switch it on or off. The setting stays in your browser (localStorage) and is not transmitted. It is needed for your choice to work (§ 25 (2) no. 2 TDDDG).',
      ],
      [
        'Pictures, texts and maps by others',
        'Our server fetches pictures from Wikimedia Commons, texts from Wikipedia and elevation data, and passes them on. These services learn nothing about your visit. If you follow a link to another site, its rules apply.',
      ],
      ...(o.email
        ? ([
            [
              'If you write to us',
              'We use your details only to answer you, and delete them when they are no longer needed (Art. 6 (1) (f) GDPR).',
            ],
          ] satisfies Section[])
        : []),
      [
        'Your rights',
        'You can ask for access, correction, deletion and restriction of processing, and object to it (Art. 15 to 21 GDPR). You can also complain to a data protection authority (Art. 77 GDPR).',
      ],
    ],
  }),
};

const who = (o: Operator) => [o.name, ...(o.address ?? [])].map(safe).join('<br>');

function contact(o: Operator, email: string, phone: string, website: string): string {
  const link = (href: string, text: string) => `<a href="${safe(href)}">${safe(text)}</a>`;
  return [
    o.email && `${email}: ${link(`mailto:${o.email}`, o.email)}`,
    o.phone && `${phone}: ${safe(o.phone)}`,
    o.website && `${website}: ${link(o.website, o.website)}`,
  ]
    .filter(Boolean)
    .join('<br>');
}

function safe(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
