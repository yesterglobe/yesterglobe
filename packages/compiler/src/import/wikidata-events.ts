import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { LonLat } from '@atlas/format';
import { cached, request } from '../net.ts';
import { DATASETS_DIR } from '../paths.ts';

const SPARQL = 'https://query.wikidata.org/sparql';
const API = 'https://www.wikidata.org/w/api.php';

/** Which classes become which kind. Earlier entries win when an item belongs to several. */
const CLASSES: { kind: string; item: string; sitelinks: number }[] = [
  { kind: 'event.atrocity', item: 'Q41397', sitelinks: 24 },
  { kind: 'event.atrocity', item: 'Q3199915', sitelinks: 24 },
  { kind: 'event.battle.siege', item: 'Q188055', sitelinks: 24 },
  { kind: 'event.battle.naval', item: 'Q1261499', sitelinks: 24 },
  { kind: 'event.battle', item: 'Q178561', sitelinks: 30 },
  { kind: 'event.politics.treaty', item: 'Q131569', sitelinks: 24 },
  { kind: 'event.politics.revolution', item: 'Q10931', sitelinks: 24 },
  { kind: 'event.politics.revolution', item: 'Q45382', sitelinks: 24 },
  { kind: 'event.politics.uprising', item: 'Q124734', sitelinks: 24 },
  { kind: 'event.disaster.earthquake', item: 'Q7944', sitelinks: 18 },
  { kind: 'event.disaster.eruption', item: 'Q7692360', sitelinks: 10 },
  { kind: 'event.disaster', item: 'Q3839081', sitelinks: 30 },
  { kind: 'event.disaster', item: 'Q8065', sitelinks: 30 },
  { kind: 'event.politics', item: 'Q3882219', sitelinks: 30 },
  { kind: 'event.exploration', item: 'Q2401485', sitelinks: 20 },
  { kind: 'event.science', item: 'Q752783', sitelinks: 20 },
  { kind: 'event.war', item: 'Q198', sitelinks: 50 },
];

/** What people did to people, although Wikidata files it under disasters. The first match wins. */
const DONE_BY_PEOPLE: { kind: string; items: string[] }[] = [
  // Assassination, political murder.
  { kind: 'event.politics', items: ['Q3882219', 'Q1139665'] },
  // Massacre, mass murder, murder, mass shooting, pogrom, arson.
  {
    kind: 'event.atrocity',
    items: ['Q3199915', 'Q750215', 'Q135010', 'Q132821', 'Q21480300', 'Q177716', 'Q327541'],
  },
  // School shooting, and shooting rampage as such.
  { kind: 'event.atrocity', items: ['Q473853', 'Q3307578'] },
  // Terrorist attack and its forms: bomb, suicide attack, car, knife, taking of hostages.
  {
    kind: 'event.atrocity',
    items: ['Q2223653', 'Q891854', 'Q217327', 'Q18493502', 'Q25917186', 'Q25917154'],
  },
  { kind: 'event.atrocity', items: ['Q18711682', 'Q6813020', 'Q1371150'] },
];

/** "Earthquake" below an earthquake: a description that tells no more than the kind does. */
const SAYS_NOTHING =
  /^(\d{4} )?(völkerrechtlicher |international )?(vertrag|treaty|friedensvertrag|peace treaty|erdbeben|earthquake|naturkatastrophe|vulkanausbruch|volcanic eruption|schlacht|battle|massaker|massacre)( \d{4}| \(\d{4}\))?$/i;

interface TimeValue {
  time: string;
  precision: number;
  calendarmodel: string;
}
interface Claim {
  rank: string;
  mainsnak: { datavalue?: { value: unknown } };
}
interface Entity {
  id: string;
  labels: Record<string, { value: string }>;
  descriptions: Record<string, { value: string }>;
  sitelinks: Record<string, { title: string }>;
  claims: Record<string, Claim[]>;
}

/**
 * Fills the globe outside our curated chapters: well-known events with a place and
 * a date from Wikidata (CC0). They are marked as imported and never overwrite a
 * curated record. What Wikidata gets wrong for our purpose is set right in
 * corrections.json, which survives the next import.
 */
export async function importWikidataEvents(dataset: string): Promise<string> {
  const kinds = new Map<string, string>();
  const fame = new Map<string, number>();
  const found = await pool(CLASSES, 2, ({ item, sitelinks }) => candidates(item, sitelinks));
  found.forEach((rows, i) => {
    for (const [qid, links] of rows) {
      if (!kinds.has(qid)) kinds.set(qid, CLASSES[i]?.kind ?? 'event');
      fame.set(qid, links);
    }
  });

  const entities = await fetchEntities([...kinds.keys()]);
  const places = new Set<string>();
  for (const entity of entities.values()) {
    const location = idOf(best(entity, 'P276'));
    if (!best(entity, 'P625') && location) places.add(location);
  }
  const locations = await fetchEntities([...places], 'claims');

  const folder = path.join(DATASETS_DIR, dataset);
  const corrections = JSON.parse(
    await readFile(path.join(folder, 'corrections.json'), 'utf8'),
  ) as Record<string, ({ because: string } & Record<string, unknown>) | null>;
  const records: NonNullable<ReturnType<typeof toRecord>>[] = [];
  const counts = new Map<string, number>();
  for (const [qid, entity] of entities) {
    const position =
      coordinate(entity) ?? coordinate(locations.get(idOf(best(entity, 'P276')) ?? ''));
    const found =
      position && toRecord(entity, kindOf(entity, kinds.get(qid)), fame.get(qid) ?? 0, position);
    if (!found || corrections[qid] === null) continue;
    const { because: _, ...correction } = corrections[qid] ?? {};
    const record = { ...found, ...correction };
    counts.set(record.kind, (counts.get(record.kind) ?? 0) + 1);
    records.push(record);
  }
  // The number in the id keeps the file in the same order from import to import.
  records.sort((a, b) => Number(a.id.slice(4)) - Number(b.id.slice(4)));
  tellApart(records);
  await writeFile(
    path.join(folder, 'events.ndjson'),
    `${records.map((record) => JSON.stringify(record)).join('\n')}\n`,
  );
  return `${records.length} events\n  ${[...counts].map(([k, n]) => `${k} ${n}`).join('\n  ')}`;
}

/** The kind of the class that found an event, unless the event itself says it better. */
export function kindOf(entity: Pick<Entity, 'claims'>, found = 'event'): string {
  if (found !== 'event.disaster') return found;
  const items = new Set(
    entity.claims.P31?.filter((c) => c.rank !== 'deprecated').map((c) =>
      idOf(c.mainsnak.datavalue?.value),
    ),
  );
  return (
    DONE_BY_PEOPLE.find((class_) => class_.items.some((item) => items.has(item)))?.kind ?? found
  );
}

/** There are nine treaties of Paris. Events that share a title carry their year behind it. */
export function tellApart(
  records: { title: Record<'de' | 'en', string>; time: { start: string } }[],
): void {
  for (const locale of ['de', 'en'] as const) {
    const same = Map.groupBy(records, (r) => r.title[locale].toLowerCase());
    for (const group of same.values()) {
      if (group.length < 2) continue;
      for (const record of group) {
        const year = Number(/^-?\d+/.exec(record.time.start)?.[0]);
        const before = { de: `${1 - year} v. Chr.`, en: `${1 - year} BCE` }[locale];
        record.title = {
          ...record.title,
          [locale]: `${record.title[locale]} (${year > 0 ? year : before})`,
        };
      }
    }
  }
}

/** Runs `job` for every item with a fixed number of workers, keeping the order. */
async function pool<T, R>(
  items: readonly T[],
  size: number,
  job: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: size }, async () => {
      for (let i = next++; i < items.length; i = next++) results[i] = await job(items[i] as T);
    }),
  );
  return results;
}

/** Only ids and fame: small enough for the query service to answer in seconds. */
async function candidates(item: string, sitelinks: number): Promise<[string, number][]> {
  const key = `candidates ${item} ${sitelinks}`;
  return JSON.parse(await cached(key, async () => JSON.stringify(await search(item, sitelinks))));
}

async function search(item: string, sitelinks: number): Promise<[string, number][]> {
  const query = `SELECT DISTINCT ?e ?n WHERE {
    ?class wdt:P279* wd:${item} . ?e wdt:P31 ?class ; wikibase:sitelinks ?n . FILTER(?n >= ${sitelinks}) }`;
  // The service sometimes cuts an answer off without an error, so check that it is complete.
  for (let attempt = 0; attempt < 4; attempt++) {
    const response = await request(SPARQL, {
      method: 'POST',
      headers: { Accept: 'text/tab-separated-values' },
      body: new URLSearchParams({ query }),
    });
    const text = await response.text();
    const rows = text.trimEnd().split('\n').slice(1);
    const parsed = rows.map((row) => /\/(Q\d+)>\t"?(\d+)/.exec(row));
    if (text.endsWith('\n') && parsed.every((m) => m !== null)) {
      return parsed.map((m): [string, number] => [m[1] ?? '', Number(m[2])]);
    }
  }
  throw new Error(`The query service keeps sending incomplete answers for ${item}`);
}

async function fetchEntities(ids: string[], props = 'labels|descriptions|claims|sitelinks') {
  const batches = Array.from({ length: Math.ceil(ids.length / 50) }, (_, i) =>
    ids.slice(i * 50, i * 50 + 50),
  );
  const pages = await pool(batches, 2, async (batch) => {
    const params = new URLSearchParams({
      action: 'wbgetentities',
      format: 'json',
      languages: 'de|en',
      sitefilter: 'dewiki|enwiki',
      props,
      ids: batch.join('|'),
    });
    const url = `${API}?${params}`;
    const text = await cached(url, async () => {
      const answer = await (await request(url)).text();
      if (!answer.includes('"entities"'))
        throw new Error(`Unexpected answer: ${answer.slice(0, 200)}`);
      return answer;
    });
    const body = JSON.parse(text) as { entities: Record<string, Entity> };
    return Object.entries(body.entities);
  });
  return new Map(pages.flat());
}

function best(entity: Entity | undefined, property: string): unknown {
  const claims = entity?.claims?.[property]?.filter(
    (c) => c.rank !== 'deprecated' && c.mainsnak.datavalue,
  );
  const claim = claims?.find((c) => c.rank === 'preferred') ?? claims?.[0];
  return claim?.mainsnak.datavalue?.value;
}
const idOf = (value: unknown) => (value as { id?: string } | undefined)?.id;

function coordinate(entity: Entity | undefined): LonLat | null {
  const value = best(entity, 'P625') as
    | { latitude: number; longitude: number; globe: string }
    | undefined;
  return value?.globe.endsWith('/Q2') ? [round(value.longitude), round(value.latitude)] : null;
}

function toRecord(entity: Entity, kind: string, links: number, at: LonLat) {
  const start = toEdtf((best(entity, 'P580') ?? best(entity, 'P585')) as TimeValue | undefined);
  const end = best(entity, 'P580') ? toEdtf(best(entity, 'P582') as TimeValue | undefined) : null;
  const de = entity.labels.de?.value;
  const en = entity.labels.en?.value;
  if (!start || !de || !en) return null;
  const [deText, enText] = [entity.descriptions.de?.value, entity.descriptions.en?.value];
  const told = deText && enText && !(SAYS_NOTHING.test(deText) && SAYS_NOTHING.test(enText));
  const [deWiki, enWiki] = [entity.sitelinks.dewiki?.title, entity.sitelinks.enwiki?.title];
  return {
    id: `wd:${entity.id.toLowerCase()}`,
    kind,
    title: { de: sentence(de), en: sentence(en) },
    ...(told ? { summary: { de: sentence(deText), en: sentence(enText) } } : {}),
    time: {
      start: start.text,
      ...(end && end.julian === start.julian && end.order > start.order ? { end: end.text } : {}),
      ...(start.julian ? { calendar: 'julian' } : {}),
    },
    salience: links >= 110 ? 5 : links >= 75 ? 4 : links >= 48 ? 3 : links >= 32 ? 2 : 1,
    links: {
      wikidata: entity.id,
      wikipedia: { ...(deWiki ? { de: deWiki } : {}), ...(enWiki ? { en: enWiki } : {}) },
    },
    sources: [{ source: 'wikidata', url: `https://www.wikidata.org/wiki/${entity.id}` }],
    components: { place: { at } },
  };
}

/** Wikidata counts 44 BCE as -0044; the atlas uses astronomical years, so that is -0043. */
function toEdtf(value: TimeValue | undefined) {
  const match = /^([+-])0*(\d+)-(\d\d)-(\d\d)T/.exec(value?.time ?? '');
  if (!match || !value || value.precision < 7) return null;
  const year = match[1] === '-' ? 1 - Number(match[2]) : Number(match[2]);
  if (year < -9999 || year > 2100) return null;
  const y = `${year < 0 ? '-' : ''}${String(Math.abs(year)).padStart(4, '0')}`;
  const [mm, dd] = [match[3], match[4]];
  const text =
    value.precision >= 11
      ? `${y}-${mm}-${dd}`
      : value.precision === 10
        ? `${y}-${mm}`
        : value.precision === 9
          ? y
          : `${y}~`;
  return {
    text,
    // Before the reform Julian is what the atlas expects anyway.
    julian: value.calendarmodel.endsWith('Q1985786') && year > 1582,
    order: year * 10000 + Number(mm) * 100 + Number(dd),
  };
}

const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const round = (n: number) => Math.round(n * 1e4) / 1e4;
