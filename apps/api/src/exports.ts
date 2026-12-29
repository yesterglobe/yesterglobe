import { type Instant, ONGOING, parseSpan, type SpanInput, toCivil } from '@atlas/chronology';
import type { AtlasRecord } from '@atlas/format';
import { type AtlasStore, type Borders, openBorders } from '@atlas/store';

/** The data for other programs, in forms they already know. */

type Dataset = ReturnType<AtlasStore['manifest']>['datasets'][number];

const TERMS: Record<string, string> = {
  'CC-BY-4.0': 'https://creativecommons.org/licenses/by/4.0/',
  'CC0-1.0': 'https://creativecommons.org/publicdomain/zero/1.0/',
};

export function listDatasets(store: AtlasStore) {
  return store.manifest().datasets.map((d) => {
    const records = store.documents(d.id).length;
    return {
      ...d,
      records,
      ...(records > 0
        ? {
            downloads: ['json', 'geojson', 'csv'].map((form) => `/v1/datasets/${d.id}.${form}`),
          }
        : {}),
    };
  });
}

export function datasetAs(
  store: AtlasStore,
  id: string,
  form: string,
): { text: string; mime: string } | null {
  const dataset = store.manifest().datasets.find((d) => d.id === id);
  const records = dataset ? store.documents(id) : [];
  if (!dataset || records.length === 0) return null;
  if (form === 'json')
    return { text: JSON.stringify({ dataset, records }), mime: 'application/json' };
  if (form === 'geojson')
    return { text: JSON.stringify(places(dataset, records)), mime: 'application/geo+json' };
  return { text: table(records), mime: 'text/csv; charset=utf-8' };
}

/** A collection may carry more than GeoJSON asks for. Without the licence nobody could use it. */
const terms = (d: Dataset) => ({
  license: TERMS[d.license] ?? d.license,
  attribution: d.attribution,
});

function places(dataset: Dataset, records: AtlasRecord[]) {
  return {
    type: 'FeatureCollection',
    name: dataset.id,
    ...terms(dataset),
    features: records.map((r) => {
      const { place, track } = r.components;
      const geometry = place
        ? { type: 'Point', coordinates: place.at }
        : track
          ? { type: 'LineString', coordinates: track.path.map((p) => p.at) }
          : null;
      return { type: 'Feature', id: r.id, geometry, properties: facts(r) };
    }),
  };
}

function facts(r: AtlasRecord) {
  const { start, end } = parseSpan(r.time as SpanInput);
  const { narrative } = r.components;
  return {
    kind: r.kind,
    title_en: r.title.en,
    title_de: r.title.de,
    start: start.text,
    end: end?.text ?? '',
    salience: r.salience,
    confidence: r.confidence,
    summary_en: narrative?.significance?.en ?? r.summary?.en ?? '',
    summary_de: narrative?.significance?.de ?? r.summary?.de ?? '',
    wikidata: r.links?.wikidata ?? '',
  };
}

function table(records: AtlasRecord[]): string {
  const rows = records.map((r) => {
    const [lon = '', lat = ''] = r.components.place?.at ?? [];
    return { id: r.id, ...facts(r), longitude: lon, latitude: lat };
  });
  const names = Object.keys(rows[0] ?? {});
  const cell = (value: unknown) => {
    const text = String(value ?? '');
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return `${[names, ...rows.map((r) => Object.values(r))].map((row) => row.map(cell).join(',')).join('\r\n')}\r\n`;
}

const opened = new WeakMap<AtlasStore, Borders | null>();
/** The last answers. Whoever draws an animation asks for the same few years again and again. */
const recent = new Map<string, string>();

export function bordersAt(store: AtlasStore, t: Instant): string | null {
  let borders = opened.get(store);
  if (borders === undefined) {
    borders = openBorders(store);
    opened.set(store, borders);
  }
  if (!borders) return null;
  const { revision, datasets } = store.manifest();
  const key = `${revision}/${Math.floor(t)}`;
  const known = recent.get(key);
  if (known) return known;
  const held = borders.at(t);
  const used = new Set(held.map((h) => h.entity.dataset));
  const text = JSON.stringify({
    type: 'FeatureCollection',
    name: `Borders on ${day(t)}`,
    date: day(t),
    sources: datasets.filter((d) => used.has(d.id)).map((d) => ({ dataset: d.id, ...terms(d) })),
    features: held.map((h) => ({
      type: 'Feature',
      properties: {
        name_en: h.entity.name.en,
        name_de: h.entity.name.de,
        wikidata: h.entity.wikidata ?? null,
        dataset: h.entity.dataset,
        /** In force from the first day and until before the second. Without a second, until today. */
        from: day(h.from),
        to: h.to >= ONGOING ? null : day(h.to),
      },
      geometry: { type: 'MultiPolygon', coordinates: borders.shape(h) },
    })),
  });
  if (recent.size >= 12) recent.delete(recent.keys().next().value as string);
  recent.set(key, text);
  return text;
}

function day(t: Instant): string {
  const { year, month, day: d } = toCivil(t);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${year < 0 ? '-' : ''}${String(Math.abs(year)).padStart(4, '0')}-${two(month)}-${two(d)}`;
}
