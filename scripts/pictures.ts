import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { type Browser, chromium, type Page, type Request } from '@playwright/test';
import { yearToSlug } from '../apps/site/src/time.ts';
import { YEARS } from '../apps/site/src/years.ts';
import { formatYear, fromCivil, type Locale } from '../packages/chronology/src/index.ts';

/**
 * Takes the pictures of the site from the atlas itself: the globe on the start page, one scene for
 * each story, and what messengers and networks show when someone shares a link.
 *
 *   npm run build && npm start             # in one terminal
 *   npm run pictures                       # in another, all of them
 *   npm run pictures -- year-117 home      # only those whose names begin like this
 */
const BASE = process.env.ATLAS_URL ?? 'http://localhost:4180';
const PUBLIC = path.join(import.meta.dirname, '../apps/site/public');
const wanted = process.argv.slice(2);
const isWanted = (name: string) => wanted.length === 0 || wanted.some((w) => name.startsWith(w));

interface Scene {
  t: number;
  /** Days on the timeline. Fronts and weather only appear when it is short. */
  span?: number;
  center: [number, number];
  zoom: number;
  pitch?: number;
  bearing?: number;
  names?: boolean;
  /** Shows ships, aircraft and marches on their way. */
  paths?: boolean;
  /** On board of a voyage or a sinking ship: its record, and the seconds since the start. */
  fly?: [record: string, seconds: number];
}

interface Handle {
  ready: { get(): boolean };
  clock: { pause(): void; seek(t: number): void };
  setWindow(w: { start: number; end: number }): void;
  setLayer(name: string, on: boolean): void;
  showcase(on: boolean): void;
  setInset(side: null): void;
  place(view: object): void;
  join(record: string, seconds: number): Promise<void>;
  disembark(): void;
  map: {
    setLayoutProperty(layer: string, name: string, value: string): void;
    areTilesLoaded(): boolean;
  };
}

/** Four seconds before the first landing on the Moon. */
const EAGLE: Scene = {
  t: fromCivil(1969, 7, 20) + 0.8455,
  center: [-60, 28],
  zoom: 2.4,
  fly: ['milestone:apollo-11', 369_936],
};
/** A quarter past two on board of the Titanic, five minutes before the end. */
const TITANIC: Scene = {
  t: fromCivil(1912, 4, 15) + 0.2174,
  center: [-49.95, 41.73],
  zoom: 4,
  fly: ['event:sinking-of-the-titanic', 9_900],
};
/** The first days of September 1854 in Soho, seen towards the pump in Broad Street. */
const SOHO: Scene = {
  t: fromCivil(1854, 9, 3) + 0.9,
  span: 10,
  center: [-0.1364, 51.5133],
  zoom: 16.8,
  pitch: 52,
  bearing: -28,
};
/** London on the evening of 4 September 1666 in the old calendar, when the fire has passed St Paul’s. */
const LONDON: Scene = {
  t: fromCivil(1666, 9, 14) + 0.78,
  span: 6,
  center: [-0.0998, 51.5138],
  zoom: 16.5,
  pitch: 58,
  bearing: -38,
};
/** Pompeii at five in the afternoon of 24 August 79, under the falling stones. */
const POMPEII: Scene = {
  t: fromCivil(79, 8, 24) + 0.668,
  span: 6,
  center: [14.4882, 40.7502],
  zoom: 15.6,
  pitch: 56,
  bearing: -20,
};
/** The Bay of Naples on the same afternoon, with the cloud above Vesuvius. */
const VESUVIUS: Scene = {
  t: fromCivil(79, 8, 24) + 0.62,
  span: 6,
  center: [14.36, 40.83],
  zoom: 9.9,
  pitch: 62,
  bearing: 20,
};
/** The sea the Polynesians crossed, while Hōkūleʻa follows the stars from Maui to Tahiti in 1976. */
/** Etruscans, Celts, Thracians and Scythians beside Greeks and Romans, 400 BCE. */
const EARLY_EUROPE: Scene = {
  t: fromCivil(-399, 7, 1),
  span: 2000,
  center: [13, 47],
  zoom: 3.9,
};
const OCEANIA: Scene = { t: fromCivil(1976, 5, 22), center: [-172, -12], zoom: 2.6 };
/** The first summer of the war between Athens and Sparta, 431 BCE. There is a year 0, so it is year -430. */
const GREECE: Scene = {
  t: fromCivil(-430, 7, 1),
  span: 2000,
  center: [23.9, 38.1],
  zoom: 5.5,
};
const ROME: Scene = { t: fromCivil(117, 7, 1), center: [18, 34], zoom: 3.1 };
const POLAND: Scene = {
  t: fromCivil(1939, 9, 14),
  span: 40,
  center: [20.5, 51.6],
  zoom: 5.1,
  pitch: 30,
};
const FRANCE: Scene = {
  t: fromCivil(1940, 5, 21),
  span: 60,
  center: [3.6, 49.3],
  zoom: 5.5,
  pitch: 35,
};
const BRITAIN: Scene = {
  t: fromCivil(1940, 9, 7) + 0.67,
  span: 40,
  center: [1.2, 51.2],
  zoom: 6.6,
  pitch: 25,
};
const NORWAY: Scene = {
  t: fromCivil(1940, 4, 26),
  span: 40,
  center: [12.5, 63.2],
  zoom: 4.6,
  pitch: 25,
};
const ITALY: Scene = {
  t: fromCivil(1940, 11, 12),
  span: 40,
  center: [19, 36.6],
  zoom: 4.3,
  pitch: 25,
};
const BALKANS: Scene = {
  t: fromCivil(1941, 5, 20) + 0.33,
  span: 40,
  center: [22, 38.6],
  zoom: 4.8,
  pitch: 25,
};
const EAST: Scene = {
  t: fromCivil(1941, 11, 30),
  span: 60,
  center: [32.5, 54.6],
  zoom: 4.5,
  pitch: 25,
};
const STALINGRAD: Scene = {
  t: fromCivil(1942, 11, 22),
  span: 60,
  center: [40.2, 48.7],
  zoom: 5.9,
};
const DNIEPER: Scene = {
  t: fromCivil(1943, 11, 6),
  span: 60,
  center: [33.2, 49.9],
  zoom: 5.2,
};
const VISTULA: Scene = {
  t: fromCivil(1944, 7, 27),
  span: 60,
  center: [24.6, 53.2],
  zoom: 4.9,
};
const NORMANDY: Scene = {
  t: fromCivil(1944, 8, 24),
  span: 60,
  center: [2.4, 48.6],
  zoom: 5.6,
};
const ADRIATIC: Scene = {
  t: fromCivil(1944, 10, 16),
  span: 60,
  center: [18.6, 41.0],
  zoom: 4.9,
};
/** The armies have met on the Elbe, and Berlin is surrounded. */
const ELBE: Scene = {
  t: fromCivil(1945, 4, 26),
  span: 60,
  center: [12.4, 50.6],
  zoom: 4.7,
};
/** The Allies are back on Leyte, and three fleets are on their way there. */
const LEYTE: Scene = {
  t: fromCivil(1944, 10, 24),
  span: 60,
  center: [123.2, 11.6],
  zoom: 4.7,
};
/** The night of the firestorm, with the bombers on their way across the North Sea. */
const HAMBURG: Scene = {
  t: fromCivil(1943, 7, 27) + 22.95 / 24,
  span: 3,
  center: [5.4, 53.3],
  zoom: 5.4,
  paths: true,
};
/** The Bismarck in May 1941, hunted from two sides. */
const CONVOYS: Scene = {
  t: fromCivil(1941, 5, 25) + 0.5,
  span: 12,
  center: [-24, 56],
  zoom: 3.6,
  paths: true,
};
/** Autumn of 1942, when most of Europe is in the hands of the murderers. */
const HOLOCAUST: Scene = {
  t: fromCivil(1942, 10, 27),
  span: 60,
  center: [18.6, 50.6],
  zoom: 4.4,
};

const MEZZOGIORNO: Scene = {
  t: fromCivil(1943, 9, 13),
  span: 60,
  center: [14.2, 41.3],
  zoom: 5.5,
  pitch: 20,
};
const SOLOMONS: Scene = {
  t: fromCivil(1942, 9, 8),
  span: 60,
  center: [153.6, -8.2],
  zoom: 5.6,
  pitch: 20,
};
const DESERT: Scene = {
  t: fromCivil(1942, 7, 2),
  span: 60,
  center: [25.8, 32.4],
  zoom: 5.9,
  pitch: 25,
};
const PACIFIC: Scene = {
  t: fromCivil(1942, 2, 9),
  span: 60,
  center: [113, 5],
  zoom: 4.2,
  pitch: 25,
};
const ATLANTIC: Scene = {
  t: fromCivil(1492, 10, 12),
  span: 300,
  center: [-52, 21],
  zoom: 2.9,
};
const COLONIES: Scene = {
  t: fromCivil(1776, 12, 26),
  span: 300,
  center: [-74.5, 40.6],
  zoom: 5.4,
  pitch: 25,
};
/** The wagons to Oregon near Fort Laramie, in the lands of the Lakota, Cheyenne and Crow. */
const WEST: Scene = { t: fromCivil(1843, 7, 14), span: 300, center: [-102, 41], zoom: 3.6 };
const CIVIL_WAR: Scene = {
  t: fromCivil(1863, 7, 2),
  span: 90,
  center: [-84, 35.4],
  zoom: 4.5,
  pitch: 25,
};
/** The voyage of the Oregon around South America, for want of a canal. */
const OREGON: Scene = {
  t: fromCivil(1898, 5, 20),
  span: 160,
  center: [-80, 6],
  zoom: 2.1,
  paths: true,
};
/** The week of the coup in Chile. */
const AMERICAS_1973: Scene = {
  t: fromCivil(1973, 9, 14),
  span: 400,
  center: [-82, 4],
  zoom: 1.9,
};
/** Mansa Musa brings his gold to Cairo. */
const AFRICA: Scene = {
  t: fromCivil(1324, 11, 10),
  span: 500,
  center: [16, 14],
  zoom: 2.3,
  paths: true,
};
/** The autumn of 1960, when seventeen new states stood on the map. */
const AFRICA_1960: Scene = {
  t: fromCivil(1960, 11, 28),
  center: [17, 3],
  zoom: 2.35,
};
/** Xuanzang crosses Asia on foot, between the empires of the Tang, the Turks and the Sasanians. */
const ASIA: Scene = {
  t: fromCivil(631, 3, 1),
  span: 12,
  center: [84, 30],
  zoom: 2.45,
  paths: true,
};
/** Marco Polo reaches China, and the Mongols rule from Korea to the Black Sea. */
const ASIA_MONGOLS: Scene = {
  t: fromCivil(1275, 5, 20),
  span: 12,
  center: [80, 36],
  zoom: 2.35,
  paths: true,
};
const ASIA_COLONIAL: Scene = {
  t: fromCivil(1905, 5, 20),
  span: 2,
  center: [92, 32],
  zoom: 2.35,
  paths: true,
};
/** The Dalai Lama on his way to India, between states that were colonies a few years before. */
const ASIA_FREE: Scene = {
  t: fromCivil(1959, 3, 28),
  span: 12,
  center: [92, 27],
  zoom: 2.35,
  paths: true,
};
/** Vikings sail to Seville, a year after the grandsons of Charlemagne divided his empire. */
const EUROPE_EARLY: Scene = {
  t: fromCivil(844, 9, 28),
  span: 60,
  center: [6, 45],
  zoom: 3.5,
  paths: true,
};
/** The plague has reached Paris and Venice, half a year after the ships from Kaffa. */
const EUROPE_LATE: Scene = {
  t: fromCivil(1348, 8, 20),
  span: 60,
  center: [6, 45],
  zoom: 3.5,
  paths: true,
};
/** The Armada on its way home around Scotland and Ireland, chased by storms. */
const EUROPE_MODERN: Scene = {
  t: fromCivil(1588, 9, 28),
  span: 60,
  center: [-3, 53],
  zoom: 3.7,
  paths: true,
};
/** The army that marched to Moscow on its way back, behind it the whole of Napoleon's Europe. */
const EUROPE_NATIONS: Scene = {
  t: fromCivil(1812, 11, 20),
  span: 60,
  center: [24, 52],
  zoom: 3.7,
  paths: true,
};
/** The spring after the Wall: the Iron Curtain has gone, the Soviet Union and Yugoslavia still stand. */
const EUROPE_UNITED: Scene = {
  t: fromCivil(1990, 3, 12),
  span: 60,
  center: [20, 51],
  zoom: 3.7,
};
/** Berlin at twenty past midnight, with all crossings open. */
const BERLIN: Scene = {
  t: fromCivil(1989, 11, 9) + 23.33 / 24,
  span: 0.3,
  center: [13.385, 52.519],
  zoom: 12.7,
  pitch: 56,
  bearing: -20,
};
const WORLD: Scene = { t: fromCivil(117, 7, 1), center: [38, 30], zoom: 2.5 };

const STORIES = {
  'greece-ancient-greece': {
    scene: GREECE,
    de: ['Das antike Griechenland', 'Von den Palästen bis Platon'],
    en: ['Ancient Greece', 'From the palaces to Plato'],
  },
  'europe-what-the-earth-kept': {
    scene: EARLY_EUROPE,
    de: ['Was die Erde bewahrt hat', 'Von Newgrange bis Attila'],
    en: ['What the earth has kept', 'From Newgrange to Attila'],
  },
  'oceania-sea-of-islands': {
    scene: OCEANIA,
    de: ['Das Meer der Inseln', 'Ozeanien, von den Lapita bis heute'],
    en: ['A sea of islands', 'Oceania, from the Lapita to today'],
  },
  'rome-rise-and-fall': {
    scene: ROME,
    de: ['Rom, vom Dorf zum Weltreich', '753 v. Chr. bis 476'],
    en: ['Rome, from village to empire', '753 BCE to 476'],
  },
  'americas-before-and-after-columbus': {
    scene: ATLANTIC,
    de: ['Amerika vor und nach Kolumbus', '1050–1600'],
    en: ['The Americas before and after Columbus', '1050–1600'],
  },
  'americas-colonies-and-independence': {
    scene: COLONIES,
    de: ['Kolonien, Sklaverei und Unabhängigkeit', '1607–1783'],
    en: ['Colonies, slavery and independence', '1607–1783'],
  },
  'americas-the-way-west': {
    scene: WEST,
    de: ['Der Weg nach Westen', '1784–1860'],
    en: ['The way west', '1784–1860'],
  },
  'americas-war-over-slavery': {
    scene: CIVIL_WAR,
    de: ['Der Krieg um die Sklaverei', '1857–1877'],
    en: ['The war over slavery', '1857–1877'],
  },
  'americas-freedom-and-power': {
    scene: OREGON,
    de: ['Amerika zwischen Freiheit und Macht', '1877–1945'],
    en: ['The Americas between freedom and power', '1877–1945'],
  },
  'americas-in-search-of-justice': {
    scene: AMERICAS_1973,
    de: ['Amerika und die Suche nach Gerechtigkeit', '1947–2022'],
    en: ['The Americas in search of justice', '1947–2022'],
  },
  'africa-before-colonial-rule': {
    scene: AFRICA,
    de: ['Afrika vor der Kolonialzeit', '3100 v. Chr. – 1884'],
    en: ['Africa before colonial rule', '3100 BCE – 1884'],
  },
  'africa-conquest-and-freedom': {
    scene: AFRICA_1960,
    de: ['Afrika: Eroberung und Freiheit', '1884–2025'],
    en: ['Africa: conquest and freedom', '1884–2025'],
  },
  'asia-from-uruk-to-angkor': {
    scene: ASIA,
    de: ['Asien von Uruk bis Angkor', '3200 v. Chr. – 1206'],
    en: ['Asia from Uruk to Angkor', '3200 BCE – 1206'],
  },
  'asia-from-genghis-khan-to-1800': {
    scene: ASIA_MONGOLS,
    de: ['Asien von Dschingis Khan bis 1800', '1206–1799'],
    en: ['Asia from Genghis Khan to 1800', '1206–1799'],
  },
  'asia-from-1800-to-1945': {
    scene: ASIA_COLONIAL,
    de: ['Asien von 1800 bis 1945', '1803–1945'],
    en: ['Asia from 1800 to 1945', '1803–1945'],
  },
  'asia-from-1945-to-today': {
    scene: ASIA_FREE,
    de: ['Asien von 1945 bis heute', '1945–2026'],
    en: ['Asia from 1945 to today', '1945–2026'],
  },
  'europe-from-the-end-of-rome-to-1100': {
    scene: EUROPE_EARLY,
    de: ['Europa vom Ende Roms bis 1100', '449–1100'],
    en: ['Europe from the end of Rome to 1100', '449–1100'],
  },
  'europe-from-1100-to-luther': {
    scene: EUROPE_LATE,
    de: ['Europa von 1100 bis Luther', '1100–1517'],
    en: ['Europe from 1100 to Luther', '1100–1517'],
  },
  'europe-from-luther-to-1789': {
    scene: EUROPE_MODERN,
    de: ['Europa von Luther bis 1789', '1517–1789'],
    en: ['Europe from Luther to 1789', '1517–1789'],
  },
  'europe-from-the-bastille-to-1936': {
    scene: EUROPE_NATIONS,
    de: ['Europa von 1789 bis 1936', 'Von der Bastille bis Spanien'],
    en: ['Europe from 1789 to 1936', 'From the Bastille to Spain'],
  },
  'europe-europe-since-1945': {
    scene: EUROPE_UNITED,
    de: ['Europa seit 1945', 'Mauer, Union, Ukraine'],
    en: ['Europe since 1945', 'Wall, union, Ukraine'],
  },
  'ww2-how-the-war-began': {
    scene: POLAND,
    de: ['Wie der Krieg begann', '1936–1939'],
    en: ['How the war began', '1936–1939'],
  },
  'ww2-norway-says-no': {
    scene: NORWAY,
    de: ['Norwegen sagt Nein', '1940'],
    en: ['Norway says no', '1940'],
  },
  'ww2-how-france-fell': {
    scene: FRANCE,
    de: ['Wie Frankreich fiel', '1940'],
    en: ['How France fell', '1940'],
  },
  'ww2-battle-in-the-sky': {
    scene: BRITAIN,
    de: ['Die Schlacht am Himmel', '1940–1941'],
    en: ['The battle in the sky', '1940–1941'],
  },
  'ww2-mussolinis-own-war': {
    scene: ITALY,
    de: ['Mussolinis eigener Krieg', '1940–1941'],
    en: ['Mussolini’s own war', '1940–1941'],
  },
  'ww2-the-detour-to-the-south': {
    scene: BALKANS,
    de: ['Der Umweg nach Süden', '1941'],
    en: ['The detour to the south', '1941'],
  },
  'ww2-to-the-gates-of-moscow': {
    scene: EAST,
    de: ['Bis vor Moskau', '1941–1942'],
    en: ['To the gates of Moscow', '1941–1942'],
  },
  'ww2-from-pearl-harbor-to-midway': {
    scene: PACIFIC,
    de: ['Von Pearl Harbor bis Midway', '1941–1942'],
    en: ['From Pearl Harbor to Midway', '1941–1942'],
  },
  'ww2-the-turning-point-at-stalingrad': {
    scene: STALINGRAD,
    de: ['Die Wende bei Stalingrad', '1942–1943'],
    en: ['The turning point at Stalingrad', '1942–1943'],
  },
  'ww2-from-kursk-to-kyiv': {
    scene: DNIEPER,
    de: ['Von Kursk bis Kyjiw', '1943–1944'],
    en: ['From Kursk to Kyiv', '1943–1944'],
  },
  'ww2-from-leningrad-to-budapest': {
    scene: VISTULA,
    de: ['Von Leningrad bis Budapest', '1944–1945'],
    en: ['From Leningrad to Budapest', '1944–1945'],
  },
  'ww2-from-normandy-to-the-ardennes': {
    scene: NORMANDY,
    de: ['Von der Normandie bis zu den Ardennen', '1944–1945'],
    en: ['From Normandy to the Ardennes', '1944–1945'],
  },
  'ww2-from-cassino-to-athens': {
    scene: ADRIATIC,
    de: ['Von Cassino bis Athen', '1944–1945'],
    en: ['From Cassino to Athens', '1944–1945'],
  },
  'ww2-from-the-vistula-to-nuremberg': {
    scene: ELBE,
    de: ['Von der Weichsel bis Nürnberg', '1945–1946'],
    en: ['From the Vistula to Nuremberg', '1945–1946'],
  },
  'ww2-from-the-solomons-to-tokyo-bay': {
    scene: LEYTE,
    de: ['Bis zur Bucht von Tokio', '1943–1945'],
    en: ['To Tokyo Bay', '1943–1945'],
  },
  'ww2-bombs-on-cities': {
    scene: HAMBURG,
    de: ['Bomben auf Städte', 'Der Krieg aus der Luft'],
    en: ['Bombs on cities', 'The war from the air'],
  },
  'ww2-war-for-the-atlantic': {
    scene: CONVOYS,
    de: ['Der Krieg im Atlantik', 'U-Boote, Geleitzüge, Seeleute'],
    en: ['The war in the Atlantic', 'Submarines, convoys, seamen'],
  },
  'holocaust-from-the-first-law-to-today': {
    scene: HOLOCAUST,
    de: ['Der Holocaust', 'Vom ersten Gesetz bis heute'],
    en: ['The Holocaust', 'From the first law to today'],
  },
  'berlin-wall-the-night-it-opened': {
    scene: BERLIN,
    de: ['Die Nacht, in der die Mauer fiel', 'Berlin, 9. November 1989'],
    en: ['The night the Wall fell', 'Berlin, 9 November 1989'],
  },
  'moon-landing-eight-days-to-the-moon': {
    scene: EAGLE,
    de: ['Acht Tage zum Mond und zurück', 'Apollo 11, Juli 1969'],
    en: ['Eight days to the Moon and back', 'Apollo 11, July 1969'],
  },
  'pompeii-the-last-day': {
    scene: POMPEII,
    de: ['Pompejis letzter Tag', 'Der Ausbruch des Vesuvs, 79 n. Chr.'],
    en: ['The last day of Pompeii', 'The eruption of Vesuvius, AD 79'],
  },
  'fire-london-burns': {
    scene: LONDON,
    de: ['London brennt', 'Der Große Brand, September 1666'],
    en: ['London is burning', 'The Great Fire, September 1666'],
  },
  'cholera-the-pump-in-broad-street': {
    scene: SOHO,
    de: ['Die Pumpe in der Broad Street', 'Cholera in London, Spätsommer 1854'],
    en: ['The pump in Broad Street', 'Cholera in London, late summer 1854'],
  },
  'titanic-the-night-of-the-titanic': {
    scene: TITANIC,
    de: ['Die Nacht der Titanic', '15. April 1912, Boot für Boot'],
    en: ['The night of the Titanic', '15 April 1912, boat by boat'],
  },
  'ww2-italy-changes-sides': {
    scene: MEZZOGIORNO,
    de: ['Italien wechselt die Seite', '1943'],
    en: ['Italy changes sides', '1943'],
  },
  'ww2-war-in-the-desert': {
    scene: DESERT,
    de: ['Krieg in der Wüste', '1941–1943'],
    en: ['War in the desert', '1941–1943'],
  },
  'ww2-turn-in-the-south-pacific': {
    scene: SOLOMONS,
    de: ['Die Wende im Südpazifik', '1942–1943'],
    en: ['The turn in the South Pacific', '1942–1943'],
  },
} as const;

interface Card {
  scene: Scene;
  /** The large words. Two short lines at most. */
  title: string;
  line: string;
  huge?: boolean;
}

function cards(): Map<string, Card> {
  const all = new Map<string, Card>();
  const both = (name: string, card: (locale: Locale) => Card) => {
    for (const locale of ['de', 'en'] as const) all.set(`${name}.${locale}`, card(locale));
  };
  both('home', (l) => ({
    scene: WORLD,
    title: 'Yesterglobe',
    line:
      l === 'de'
        ? 'Die Geschichte der Welt auf einem Globus'
        : 'The history of the world on a globe',
  }));
  for (const [name, story] of Object.entries(STORIES))
    both(`story-${name}`, (l) => ({ scene: story.scene, title: story[l][0], line: story[l][1] }));
  both('stories', (l) => ({
    scene: ROME,
    title: l === 'de' ? 'Erzählte Geschichte' : 'History told on a map',
    line: l === 'de' ? 'Zum Ansehen, Anhören und Lesen' : 'To watch, hear and read',
  }));
  both('topic-ancient-greece', (l) => ({
    scene: GREECE,
    title: l === 'de' ? 'Das antike Griechenland' : 'Ancient Greece',
    line: l === 'de' ? 'Athen, Sparta, Alexander' : 'Athens, Sparta, Alexander',
  }));
  both('topic-early-europe', (l) => ({
    scene: EARLY_EUROPE,
    title: l === 'de' ? 'Das frühe Europa' : 'Early Europe',
    line: l === 'de' ? 'Steinkreise, Kelten, Skythen' : 'Stone circles, Celts, Scythians',
  }));
  both('topic-oceania', (l) => ({
    scene: OCEANIA,
    title: l === 'de' ? 'Die Geschichte Ozeaniens' : 'The history of Oceania',
    line: l === 'de' ? 'Seefahrer, Kolonien, Freiheit' : 'Navigators, colonies, freedom',
  }));
  both('topic-rome', (l) => ({
    scene: ROME,
    title: l === 'de' ? 'Das alte Rom' : 'Ancient Rome',
    line: l === 'de' ? '753 v. Chr. bis 476' : '753 BCE to 476',
  }));
  both('topic-americas-to-1600', (l) => ({
    scene: ATLANTIC,
    title: l === 'de' ? 'Amerika bis 1600' : 'The Americas to 1600',
    line: l === 'de' ? 'Von Caral bis Potosí' : 'From Caral to Potosí',
  }));
  both('topic-americas-to-1783', (l) => ({
    scene: COLONIES,
    title: l === 'de' ? 'Amerika 1607 bis 1783' : 'The Americas 1607 to 1783',
    line:
      l === 'de'
        ? 'Von Jamestown bis zum Frieden von Paris'
        : 'From Jamestown to the Peace of Paris',
  }));
  both('topic-americas-to-1860', (l) => ({
    scene: WEST,
    title: l === 'de' ? 'Amerika 1783 bis 1860' : 'The Americas 1783 to 1860',
    line: l === 'de' ? 'Der Weg nach Westen' : 'The way west',
  }));
  both('topic-americas-to-1877', (l) => ({
    scene: CIVIL_WAR,
    title: l === 'de' ? 'Amerika 1857 bis 1877' : 'The Americas 1857 to 1877',
    line: l === 'de' ? 'Der Bürgerkrieg und seine Folgen' : 'The Civil War and what followed',
  }));
  both('topic-americas-to-1945', (l) => ({
    scene: OREGON,
    title: l === 'de' ? 'Amerika 1877 bis 1945' : 'The Americas 1877 to 1945',
    line: l === 'de' ? 'Land, Arbeit und Rechte' : 'Land, work and rights',
  }));
  both('topic-americas-since-1945', (l) => ({
    scene: AMERICAS_1973,
    title: l === 'de' ? 'Amerika seit 1945' : 'The Americas since 1945',
    line:
      l === 'de'
        ? 'Bürgerrechte, Diktaturen und neue Freiheit'
        : 'Civil rights, dictatorships, freedom',
  }));
  both('topic-africa-to-1884', (l) => ({
    scene: AFRICA,
    title: l === 'de' ? 'Afrika bis 1884' : 'Africa until 1884',
    line: l === 'de' ? 'Reiche, Handel und Widerstand' : 'Kingdoms, trade and resistance',
  }));
  both('topic-africa-since-1884', (l) => ({
    scene: AFRICA_1960,
    title: l === 'de' ? 'Afrika seit 1884' : 'Africa since 1884',
    line: l === 'de' ? 'Eroberung, Widerstand, Freiheit' : 'Conquest, resistance, freedom',
  }));
  both('topic-asia-to-1200', (l) => ({
    scene: ASIA,
    title: l === 'de' ? 'Asien bis 1200' : 'Asia until 1200',
    line: l === 'de' ? 'Städte, Reiche, Religionen' : 'Cities, empires, religions',
  }));
  both('topic-asia-to-1800', (l) => ({
    scene: ASIA_MONGOLS,
    title: l === 'de' ? 'Asien 1206 bis 1800' : 'Asia 1206 to 1800',
    line: l === 'de' ? 'Mongolen, Ming, Moguln, Shogune' : 'Mongols, Ming, Mughals, shoguns',
  }));
  both('topic-asia-to-1945', (l) => ({
    scene: ASIA_COLONIAL,
    title: l === 'de' ? 'Asien 1800 bis 1945' : 'Asia 1800 to 1945',
    line: l === 'de' ? 'Kolonien, Aufstände, Aufbruch' : 'Colonies, revolts, new beginnings',
  }));
  both('topic-asia-since-1945', (l) => ({
    scene: ASIA_FREE,
    title: l === 'de' ? 'Asien seit 1945' : 'Asia since 1945',
    line: l === 'de' ? 'Freiheit, Kriege, Aufstieg' : 'Freedom, wars, growth',
  }));
  both('topic-europe-to-1100', (l) => ({
    scene: EUROPE_EARLY,
    title: l === 'de' ? 'Europa bis 1100' : 'Europe until 1100',
    line: l === 'de' ? 'Könige, Mönche, Wikinger' : 'Kings, monks, Vikings',
  }));
  both('topic-europe-to-1517', (l) => ({
    scene: EUROPE_LATE,
    title: l === 'de' ? 'Europa bis 1517' : 'Europe until 1517',
    line: l === 'de' ? 'Kathedralen, Pest, Luther' : 'Cathedrals, plague, Luther',
  }));
  both('topic-europe-to-1789', (l) => ({
    scene: EUROPE_MODERN,
    title: l === 'de' ? 'Europa bis 1789' : 'Europe until 1789',
    line: l === 'de' ? 'Glaube, Kriege, Aufklärung' : 'Faith, wars, enlightenment',
  }));
  both('topic-europe-to-1936', (l) => ({
    scene: EUROPE_NATIONS,
    title: l === 'de' ? 'Europa bis 1936' : 'Europe until 1936',
    line: l === 'de' ? 'Revolution, Fabriken, Weltkrieg' : 'Revolution, factories, world war',
  }));
  both('topic-europe-since-1945', (l) => ({
    scene: EUROPE_UNITED,
    title: l === 'de' ? 'Europa seit 1945' : 'Europe since 1945',
    line: l === 'de' ? 'Kalter Krieg, Mauerfall, Union' : 'Cold War, fall of the Wall, union',
  }));
  both('topic-milestones', (l) => ({
    scene: { t: fromCivil(1969, 7, 20), center: [-60, 28], zoom: 2.4 },
    title: l === 'de' ? 'Meilensteine' : 'Milestones',
    line:
      l === 'de' ? 'Erfindungen, Erkenntnisse und Reisen' : 'Inventions, discoveries and voyages',
  }));
  both('topic-ww2-1939', (l) => ({
    scene: POLAND,
    title: l === 'de' ? 'Der Überfall auf Polen' : 'The invasion of Poland',
    line: '1936–1939',
  }));
  both('topic-ww2-1940', (l) => ({
    scene: FRANCE,
    title: l === 'de' ? 'Der Krieg im Westen' : 'The war in the west',
    line: '1940',
  }));
  both('topic-ww2-battle-of-britain', (l) => ({
    scene: BRITAIN,
    title: l === 'de' ? 'Die Luftschlacht um England' : 'The Battle of Britain',
    line: '1940–1941',
  }));
  both('topic-ww2-italy-1940', (l) => ({
    scene: ITALY,
    title: l === 'de' ? 'Italiens Krieg' : 'Italy’s war',
    line: l === 'de' ? 'Afrika und Griechenland, 1940–1941' : 'Africa and Greece, 1940–1941',
  }));
  both('topic-ww2-spring-1941', (l) => ({
    scene: BALKANS,
    title: l === 'de' ? 'Frühjahr 1941' : 'Spring 1941',
    line: l === 'de' ? 'Balkan, Kreta und Afrika' : 'The Balkans, Crete and Africa',
  }));
  both('topic-ww2-east-1941', (l) => ({
    scene: EAST,
    title: l === 'de' ? 'Überfall auf die Sowjetunion' : 'The invasion of the Soviet Union',
    line: l === 'de' ? 'Juni 1941 bis Januar 1942' : 'June 1941 to January 1942',
  }));
  both('topic-ww2-pacific-1941', (l) => ({
    scene: PACIFIC,
    title: l === 'de' ? 'Krieg im Pazifik' : 'War in the Pacific',
    line: l === 'de' ? 'Von Pearl Harbor bis Midway' : 'From Pearl Harbor to Midway',
  }));
  both('topic-ww2-east-1942', (l) => ({
    scene: STALINGRAD,
    title: l === 'de' ? 'Krieg im Osten 1942' : 'The war in the East, 1942',
    line: l === 'de' ? 'Von Charkiw bis Stalingrad' : 'From Kharkiv to Stalingrad',
  }));
  both('topic-ww2-mediterranean-1942', (l) => ({
    scene: DESERT,
    title: l === 'de' ? 'Krieg am Mittelmeer' : 'War on the Mediterranean',
    line: l === 'de' ? 'Von Tobruk bis Tunis, 1941–1943' : 'From Tobruk to Tunis, 1941–1943',
  }));
  both('topic-ww2-south-pacific-1942', (l) => ({
    scene: SOLOMONS,
    title: l === 'de' ? 'Guadalcanal und Neuguinea' : 'Guadalcanal and New Guinea',
    line: '1942–1943',
  }));
  both('topic-ww2-east-1943', (l) => ({
    scene: DNIEPER,
    title: l === 'de' ? 'Krieg im Osten 1943' : 'The war in the East, 1943',
    line: l === 'de' ? 'Von Kursk bis Kyjiw' : 'From Kursk to Kyiv',
  }));
  both('topic-ww2-east-1944', (l) => ({
    scene: VISTULA,
    title: l === 'de' ? 'Krieg im Osten 1944' : 'The war in the East, 1944',
    line: l === 'de' ? 'Von Leningrad bis Budapest' : 'From Leningrad to Budapest',
  }));
  both('topic-ww2-west-1944', (l) => ({
    scene: NORMANDY,
    title: l === 'de' ? 'Krieg im Westen 1944' : 'The war in the West, 1944',
    line: l === 'de' ? 'Von der Normandie bis zu den Ardennen' : 'From Normandy to the Ardennes',
  }));
  both('topic-ww2-mediterranean-1944', (l) => ({
    scene: ADRIATIC,
    title: l === 'de' ? 'Italien und Griechenland 1944' : 'Italy and Greece, 1944',
    line: l === 'de' ? 'Von Cassino bis Athen' : 'From Cassino to Athens',
  }));
  both('topic-ww2-europe-1945', (l) => ({
    scene: ELBE,
    title: l === 'de' ? 'Kriegsende in Europa 1945' : 'The end of the war in Europe',
    line: l === 'de' ? 'Von der Weichsel bis Nürnberg' : 'From the Vistula to Nuremberg, 1945',
  }));
  both('topic-ww2-pacific-1943', (l) => ({
    scene: LEYTE,
    title: l === 'de' ? 'Der Pazifikkrieg 1943–1945' : 'The Pacific War, 1943–1945',
    line: l === 'de' ? 'Von Tarawa bis zur Bucht von Tokio' : 'From Tarawa to Tokyo Bay',
  }));
  both('topic-ww2-bombing-war', (l) => ({
    scene: HAMBURG,
    title: l === 'de' ? 'Der Bombenkrieg in Europa' : 'The bombing war in Europe',
    line: l === 'de' ? 'Von Guernica bis Potsdam' : 'From Guernica to Potsdam',
  }));
  both('topic-ww2-atlantic', (l) => ({
    scene: CONVOYS,
    title: l === 'de' ? 'Der Krieg im Atlantik' : 'The war in the Atlantic',
    line: l === 'de' ? 'Von Scapa Flow bis New York' : 'From Scapa Flow to New York',
  }));
  both('topic-berlin-wall', (l) => ({
    scene: BERLIN,
    title: l === 'de' ? 'Die Berliner Mauer' : 'The Berlin Wall',
    line: '1961–1990',
  }));
  both('topic-moon-landing', (l) => ({
    scene: EAGLE,
    title: l === 'de' ? 'Die Mondlandung' : 'The Moon landing',
    line: '1961–1972',
  }));
  both('topic-titanic', (l) => ({
    scene: TITANIC,
    title: 'Titanic',
    line: l === 'de' ? 'Von Belfast bis zum Wrack' : 'From Belfast to the wreck',
  }));
  both('topic-great-fire-1666', (l) => ({
    scene: LONDON,
    title: l === 'de' ? 'Der Brand von London 1666' : 'The Great Fire of London, 1666',
    line: l === 'de' ? 'Und wie die Stadt neu entstand' : 'And how the city rose again',
  }));
  both('topic-pompeii-79', (l) => ({
    scene: VESUVIUS,
    title: l === 'de' ? 'Pompeji im Jahr 79' : 'Pompeii, AD 79',
    line: l === 'de' ? 'Und was man seitdem gefunden hat' : 'And what has been found since',
  }));
  both('topic-cholera-1854', (l) => ({
    scene: SOHO,
    title: l === 'de' ? 'Die Cholera in Soho 1854' : 'The cholera in Soho, 1854',
    line:
      l === 'de'
        ? 'Und wie die Welt sauberes Wasser lernte'
        : 'And how the world learned about water',
  }));
  both('topic-holocaust', (l) => ({
    scene: HOLOCAUST,
    title: l === 'de' ? 'Der Holocaust 1933–1945' : 'The Holocaust, 1933–1945',
    line:
      l === 'de'
        ? 'Was geschah, wer half, wer sich wehrte'
        : 'What happened, who helped, who resisted',
  }));
  both('topic-ww2-italy-1943', (l) => ({
    scene: MEZZOGIORNO,
    title: l === 'de' ? 'Italien und das Mittelmeer' : 'Italy and the Mediterranean',
    line: l === 'de' ? 'Von Sizilien bis Ortona, 1943' : 'From Sicily to Ortona, 1943',
  }));
  both('years', (l) => ({
    scene: { t: fromCivil(1279, 7, 1), center: [75, 38], zoom: 2.4 },
    title: l === 'de' ? 'Die Welt in jedem Jahr' : 'The world in every year',
    line: l === 'de' ? '3400 v. Chr. bis heute' : '3400 BCE until today',
  }));
  both('docs', (l) => ({
    scene: { t: fromCivil(1500, 7, 1), center: [20, 30], zoom: 2.4 },
    title: l === 'de' ? 'Mach mit' : 'Take part',
    line: l === 'de' ? 'Ein offener Atlas der Weltgeschichte' : 'An open atlas of world history',
  }));
  for (const year of YEARS)
    both(`year-${yearToSlug(year)}`, (l) => ({
      scene: { t: fromCivil(year, 7, 1), center: year < 1500 ? [58, 32] : [18, 34], zoom: 2.4 },
      title: formatYear(year, l),
      line: l === 'de' ? 'Die Welt in diesem Jahr' : 'The world in this year',
      huge: true,
    }));
  all.set('atlas', {
    scene: WORLD,
    title: 'Yesterglobe',
    line: 'Atlas der Weltgeschichte<br>Atlas of world history',
  });
  return all;
}

/** What a page still waits for. */
const open = new WeakMap<Page, Set<Request>>();

/** The bare globe, without words and controls. */
async function globe(browser: Browser, width: number, height: number): Promise<Page> {
  const page = await browser.newPage({
    viewport: { width, height },
    reducedMotion: 'reduce',
    locale: 'de-DE',
  });
  const requests = new Set<Request>();
  open.set(page, requests);
  page.on('request', (request) => requests.add(request));
  page.on('requestfinished', (request) => requests.delete(request));
  page.on('requestfailed', (request) => requests.delete(request));
  await page.goto(`${BASE}/atlas#t=0117&s=36500&at=30,20,2`);
  await page.waitForFunction(() => (window as unknown as { atlas?: Handle }).atlas?.ready.get());
  await page.addStyleTag({ content: '.interface, .voyage span { display: none !important; }' });
  return page;
}

async function take(page: Page, scene: Scene, layers: string[] = ['territories', 'fronts']) {
  await page.evaluate(async (fly) => {
    const { atlas } = window as unknown as { atlas: Handle };
    if (fly) await atlas.join(...fly);
    else atlas.disembark();
  }, scene.fly ?? null);
  if (scene.fly) {
    await page.waitForTimeout(8000);
    return page.screenshot({ type: 'png' });
  }
  await page.evaluate(
    ({ scene: s, layers: on }) => {
      const { atlas } = window as unknown as { atlas: Handle };
      atlas.setInset(null);
      for (const name of ['territories', 'fronts', 'marks', 'movements', 'weather'])
        atlas.setLayer(name, on.includes(name) || (name === 'movements' && s.paths === true));
      // Names on the map would be in one language only.
      for (const id of ['label-sea', 'unit', 'gate', 'landmark', 'street-name'])
        atlas.map.setLayoutProperty(id, 'visibility', 'none');
      for (const id of ['label-state', 'town'])
        atlas.map.setLayoutProperty(id, 'visibility', s.names ? 'visible' : 'none');
      const span = s.span ?? 36500;
      atlas.setWindow({ start: s.t - span / 2, end: s.t + span / 2 });
      atlas.clock.pause();
      atlas.clock.seek(s.t);
      const padding = { top: 0, bottom: 0, left: 0, right: 0 };
      atlas.place({
        center: s.center,
        zoom: s.zoom,
        pitch: s.pitch ?? 0,
        bearing: s.bearing ?? 0,
        padding,
      });
    },
    { scene, layers },
  );
  // The shapes are cut in the background, and the relief comes from far away. A front of many
  // months takes longest, and only starts when its file is there.
  await page.waitForTimeout(500);
  for (let waited = 0; open.get(page)?.size && waited < 40_000; waited += 250)
    await page.waitForTimeout(250);
  await page.waitForTimeout(scene.span ? 5000 : 1500);
  await page
    .waitForFunction(
      () => (window as unknown as { atlas: Handle }).atlas.map.areTilesLoaded(),
      null,
      { timeout: 15_000 },
    )
    .catch(() => console.warn('  not everything was loaded in time'));
  await page.waitForTimeout(1200);
  return page.screenshot({ type: 'png' });
}

/**
 * 1200 by 630 is what all services take. Some cut a square from the middle, so everything that has
 * to be read stands within the middle 600 pixels. WhatsApp wants less than 300 KB.
 */
function cardHtml({ title, line, huge }: Card, picture: Buffer): string {
  // "44 v. Chr." needs a second line.
  const size = huge
    ? /\d$/.test(title)
      ? 190
      : 150
    : title.length > 16
      ? 66
      : title.length > 11
        ? 78
        : 84;
  return `<!doctype html><style>
@font-face { font-family: A; src: url(/site/archivo.woff2); font-weight: 100 900; font-stretch: 62% 125%; }
@font-face { font-family: A; src: url(/site/archivo-ext.woff2); font-weight: 100 900; font-stretch: 62% 125%; unicode-range: U+0100-02BA; }
* { margin: 0; box-sizing: border-box; }
body { width: 1200px; height: 630px; overflow: hidden; background: #070b10; color: #f6f3ea; font-family: A; }
.globe { position: absolute; inset: 0; background: url(data:image/png;base64,${picture.toString('base64')}) center; }
.shade { position: absolute; inset: 0; background: radial-gradient(ellipse 420px 250px at 50% 56%, rgb(7 11 16 / .74), transparent), linear-gradient(rgb(7 11 16 / .5), transparent 30%, transparent 55%, rgb(7 11 16 / .8)); }
.words { position: absolute; inset: 0 300px; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; }
.mark { width: ${title === 'Yesterglobe' ? 104 : 64}px; margin-bottom: ${title === 'Yesterglobe' ? 24 : 20}px; }
h1 { font-size: ${size}px; line-height: 1.02; font-weight: 760; font-stretch: ${title.length > 11 && !huge ? 112 : 122}%; letter-spacing: -.03em; text-wrap: balance; text-shadow: 0 2px 30px rgb(7 11 16 / .8); }
small { display: block; margin-top: -4px; font-size: .4em; line-height: 1.1; letter-spacing: -.01em; }
p { margin-top: 20px; font-size: 31px; line-height: 1.25; font-weight: 560; font-stretch: 104%; text-wrap: balance; text-shadow: 0 1px 14px rgb(7 11 16 / .95); }
.name { position: absolute; bottom: 34px; margin: 0; font-size: 27px; font-weight: 700; font-stretch: 122%; }
</style><div class="globe"></div><div class="shade"></div>
<div class="words"><img class="mark" src="/icon.svg" alt=""><h1>${title.replace(/\u00a0?\s?(v\. Chr\.|BCE)$/, '<small>$1</small>')}</h1><p>${line}</p>${title === 'Yesterglobe' ? '' : '<p class="name">Yesterglobe</p>'}</div>`;
}

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}),
});
await mkdir(path.join(PUBLIC, 'share'), { recursive: true });

const save = async (name: string, bytes: Uint8Array) => {
  await writeFile(path.join(PUBLIC, name), bytes);
  console.log(`${name.padEnd(44)} ${(bytes.length / 1024).toFixed(0).padStart(5)} KB`);
};
/** The browser is the only tool here that can write this format. */
async function toWebp(page: Page, png: Buffer, quality: number): Promise<Buffer> {
  const url = await page.evaluate(
    async ([source, q]) => {
      const image = new Image();
      image.src = source as string;
      await image.decode();
      const canvas = document.createElement('canvas');
      [canvas.width, canvas.height] = [image.width, image.height];
      canvas.getContext('2d')?.drawImage(image, 0, 0);
      return canvas.toDataURL('image/webp', q as number);
    },
    [`data:image/png;base64,${png.toString('base64')}`, quality],
  );
  return Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
}

const paper = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await paper.goto(`${BASE}/robots.txt`);

const list = [...cards()].filter(([name]) => isWanted(name));
if (list.length > 0) {
  const stage = await globe(browser, 1200, 630);
  const taken = new Map<string, Buffer>();
  for (const [name, card] of list) {
    const key = JSON.stringify(card.scene);
    const picture = taken.get(key) ?? (await take(stage, card.scene));
    taken.set(key, picture);
    await paper.setContent(cardHtml(card, picture));
    await paper.evaluate(() => document.fonts.ready);
    let bytes = await paper.screenshot({ type: 'jpeg', quality: 86 });
    if (bytes.length > 280_000) bytes = await paper.screenshot({ type: 'jpeg', quality: 72 });
    await save(`share/${name}.jpg`, bytes);
  }
  await stage.close();
}
if (Object.keys(STORIES).some((name) => isWanted(`scene-${name}`))) {
  const stage = await globe(browser, 960, 600);
  for (const [name, { scene }] of Object.entries(STORIES)) {
    if (!isWanted(`scene-${name}`)) continue;
    await take(stage, { ...scene, zoom: scene.zoom - 0.2 });
    await save(`scene-${name}.jpg`, await stage.screenshot({ type: 'jpeg', quality: 80 }));
  }
  await stage.close();
}
if (isWanted('front')) {
  const stage = await globe(browser, 1280, 800);
  await take(stage, { ...FRANCE, center: [3.1, 49.9], zoom: 6.3, names: true }, [
    'territories',
    'fronts',
    'marks',
    'movements',
  ]);
  await save('front.jpg', await stage.screenshot({ type: 'jpeg', quality: 80 }));
  await stage.close();
}
if (isWanted('globe')) {
  const stage = await globe(browser, 1400, 1400);
  const png = await take(stage, { ...WORLD, center: [30, 26], zoom: 3.15 });
  await paper.goto(`${BASE}/robots.txt`);
  await save('globe.webp', await toWebp(paper, png, 0.8));
  await stage.close();
}
await browser.close();
