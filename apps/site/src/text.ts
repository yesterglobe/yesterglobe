import type { Locale } from '@atlas/chronology';

/** Every word that stands on more than one page. Texts of a single page live with that page. */
const de = {
  language: 'Deutsch',
  otherLanguage: 'English',
  skip: 'Zum Inhalt springen',
  tagline: 'Die Geschichte der Welt, an jedem einzelnen Tag.',
  openAtlas: 'Atlas öffnen',
  menu: 'Menü',
  stories: 'Geschichten',
  topics: 'Themen',
  years: 'Jahre',
  data: 'Daten',
  docs: 'Mitmachen',
  home: 'Start',
  onThisPage: 'Auf dieser Seite',
  explore: 'Entdecken',
  project: 'Projekt',
  source: 'Quellcode auf GitHub',
  report: 'Fehler melden',
  license: 'Lizenzen',
  legal: 'Impressum und Datenschutz',
  api: 'Schnittstelle (API)',
  forAgents: 'Für KI-Dienste (llms.txt)',
  asMarkdown: 'Diese Seite als Markdown',
  footer:
    'Ein offenes Projekt. Texte und eigene Daten stehen unter CC BY 4.0, der Code unter der MIT-Lizenz.',
  showInAtlas: 'Im Atlas ansehen',
  listen: 'Im Atlas ansehen und anhören',
  editFile: 'Datei auf GitHub öffnen',
  asJson: 'Als JSON',
  before: 'Davor',
  after: 'Danach',
  parties: 'Beteiligte',
  numbers: 'Zahlen',
  context: 'Zusammenhang',
  thatYear: (y: string) => `Weltkarte ${y}: alle Staaten und was noch geschah`,
  sources: 'Quellen',
  aboutRecord: 'Über diesen Eintrag',
  curated: 'Für den Atlas geschrieben und mit Quellen belegt.',
  mapCredit: 'Grenzen',
  coast: 'Küsten: Natural Earth',
  dataset: 'Datensatz',
  id: 'Kennung',
  photo: 'Bild',
  readMore: 'Mehr dazu',
  wikipedia: 'Wikipedia-Artikel',
  events: 'Ereignisse',
  states: 'Staaten',
  confidence: {
    documented: 'Gut belegt',
    approximate: 'Ungefähre Angabe',
    disputed: 'In der Forschung umstritten',
    legendary: 'Legendär überliefert',
    derived: 'Berechnet',
  },
  measures: {
    killed: 'Tote',
    casualties: 'Verluste',
    captured: 'Gefangene',
    strength: 'Stärke',
    displaced: 'Vertriebene',
    victims: 'Opfer',
  },
  roles: {
    attacker: 'Angreifer',
    defender: 'Verteidiger',
    signatory: 'Unterzeichner',
    victim: 'Opfer',
    perpetrator: 'Täter',
    participant: 'Beteiligt',
  },
  relations: {
    'part-of': ['Teil von', 'Dazu gehört'],
    'caused-by': ['Ausgelöst durch', 'Folge davon'],
    follows: ['Folgt auf', 'Danach'],
    about: ['Handelt von', 'Thema in'],
  } as Record<string, [string, string]>,
};

export type Text = typeof de;

const en: Text = {
  language: 'English',
  otherLanguage: 'Deutsch',
  skip: 'Skip to content',
  tagline: 'The history of the world, on every single day.',
  openAtlas: 'Open the atlas',
  menu: 'Menu',
  stories: 'Stories',
  topics: 'Topics',
  years: 'Years',
  data: 'Data',
  docs: 'Contribute',
  home: 'Home',
  onThisPage: 'On this page',
  explore: 'Explore',
  project: 'Project',
  source: 'Source code on GitHub',
  report: 'Report a mistake',
  license: 'Licences',
  legal: 'Legal notice and privacy',
  api: 'API',
  forAgents: 'For AI services (llms.txt)',
  asMarkdown: 'This page as Markdown',
  footer:
    'An open project. Texts and our own data are under CC BY 4.0, the code is under the MIT licence.',
  showInAtlas: 'Show in the atlas',
  listen: 'Watch and listen in the atlas',
  editFile: 'Open the file on GitHub',
  asJson: 'As JSON',
  before: 'Before',
  after: 'After',
  parties: 'Parties',
  numbers: 'Numbers',
  context: 'Context',
  thatYear: (y: string) => `World map ${y}: all states and what else happened`,
  sources: 'Sources',
  aboutRecord: 'About this entry',
  curated: 'Written for the atlas and backed by sources.',
  mapCredit: 'Borders',
  coast: 'Coasts: Natural Earth',
  dataset: 'Dataset',
  id: 'Identifier',
  photo: 'Picture',
  readMore: 'Read more',
  wikipedia: 'Wikipedia article',
  events: 'Events',
  states: 'States',
  confidence: {
    documented: 'Well documented',
    approximate: 'Approximate',
    disputed: 'Disputed among historians',
    legendary: 'Handed down as legend',
    derived: 'Computed',
  },
  measures: {
    killed: 'Dead',
    casualties: 'Casualties',
    captured: 'Prisoners',
    strength: 'Strength',
    displaced: 'Displaced',
    victims: 'Victims',
  },
  roles: {
    attacker: 'Attacker',
    defender: 'Defender',
    signatory: 'Signatory',
    victim: 'Victim',
    perpetrator: 'Perpetrator',
    participant: 'Participant',
  },
  relations: {
    'part-of': ['Part of', 'Includes'],
    'caused-by': ['Caused by', 'Led to'],
    follows: ['Follows', 'Afterwards'],
    about: ['About', 'Subject of'],
  },
};

export const TEXT: Record<Locale, Text> = { de, en };
export const LOCALES: readonly Locale[] = ['de', 'en'];
export const otherLocale = (locale: Locale): Locale => (locale === 'de' ? 'en' : 'de');

export const REPOSITORY = 'https://github.com/yesterglobe/yesterglobe';
export const fileOnGitHub = (file: string) => `${REPOSITORY}/blob/main/${file}`;

/** The form for corrections, already filled in with what it is about. */
export function correctionForm(record?: string): string {
  const query = new URLSearchParams({ template: 'correction.yml' });
  if (record) query.set('record', record);
  return `${REPOSITORY}/issues/new?${query}`;
}
