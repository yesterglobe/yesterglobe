import { existsSync, readFileSync } from 'node:fs';
import type { Instant, Locale } from '@atlas/chronology';
import type { I18nText, LonLat, Manifest, RecordDetail, RecordSummary } from '@atlas/format';
import { type AtlasStore, type Borders, openBorders } from '@atlas/store';
import { Cartographer } from './map.ts';
import { Memory } from './memory.ts';
import type { ShareImage } from './page.ts';

export interface Entry {
  id: string;
  detail: RecordDetail;
  /** Address without the language, or null if the record has no page. */
  path: string | null;
  /** Without enough text of our own a page exists, but nobody is sent there. */
  thin: boolean;
}

/** Fewer words than this are a caption, not an article. */
const ENOUGH_WORDS = 40;

/** What we wrote ourselves, ready to be put on pages. */
export class Library {
  readonly store: AtlasStore;
  readonly manifest: Manifest;
  readonly borders: Borders | null;
  readonly entries = new Map<string, Entry>();
  /** Curated datasets by id, each in the order of time. */
  readonly topics = new Map<string, Entry[]>();
  /** What we tell ourselves about a year, the most important first. */
  readonly years = new Map<number, Entry[]>();
  readonly #maps: Cartographer | null;
  readonly #drawn = new Memory<string>(20_000_000);
  readonly #shares: (name: string) => string | null;

  constructor(store: AtlasStore, shares: (name: string) => string | null) {
    this.store = store;
    this.manifest = store.manifest();
    this.#shares = shares;
    this.borders = openBorders(store);
    const [sea, lakes] = [this.#rings('basemap-ocean-low'), this.#rings('basemap-lakes')];
    this.#maps = this.borders && sea ? new Cartographer(this.borders, sea, lakes ?? []) : null;
    for (const dataset of this.manifest.datasets) {
      if (dataset.origin !== 'curated') continue;
      const entries: Entry[] = [];
      for (const { id } of store.documents(dataset.id)) {
        const detail = store.record(id);
        if (!detail) continue;
        const entry = { id, detail, path: pathOf(detail), thin: words(detail) < ENOUGH_WORDS };
        this.entries.set(id, entry);
        entries.push(entry);
      }
      if (entries.length > 0) this.topics.set(dataset.id, entries);
    }
    for (const entry of this.entries.values()) {
      const { precision, qualifier, civil } = entry.detail.time.start;
      // "Around 1450" and "in the 15th century" say nothing about a single year.
      if (!entry.path?.startsWith('events/') || entry.thin) continue;
      if (qualifier !== 'exact' || precision === 'decade' || precision === 'century') continue;
      this.years.set(civil.year, [...(this.years.get(civil.year) ?? []), entry]);
    }
    for (const entries of this.years.values())
      entries.sort((a, b) => b.detail.summary.salience - a.detail.summary.salience);
  }

  dataset(id: string) {
    return this.manifest.datasets.find((d) => d.id === id);
  }

  kind(kind: string, locale: Locale): string {
    return tr(this.manifest.kinds[kind]?.label, locale);
  }

  /** Names of states come from records if we have one, and otherwise from the borders. */
  actor(id: string, at: Instant, locale: Locale): string {
    const own = this.entries.get(id)?.detail.record.title;
    if (own) return tr(own, locale);
    const key = id.replace(/^state:/, '');
    const state = this.borders?.at(at).find((h) => h.entity.key === key);
    return state ? tr(state.entity.name, locale) : key;
  }

  /** A map is drawn when someone looks at it, and kept for a while. */
  map(key: string, draw: (maps: Cartographer) => string): (() => string) | null {
    const maps = this.#maps;
    if (!maps) return null;
    return () => {
      let svg = this.#drawn.get(key);
      if (svg === undefined) {
        svg = draw(maps);
        this.#drawn.set(key, svg, svg.length);
      }
      return svg;
    };
  }

  /** The most specific picture there is for a page. */
  share(names: string[], alt: string): ShareImage {
    for (const name of names) {
      const src = this.#shares(name);
      if (src) return { src, alt, width: 1200, height: 630 };
    }
    return { src: '/site/icon-512.png', alt: 'Yesterglobe', width: 512, height: 512 };
  }

  #rings(id: string): LonLat[][] | null {
    const url = this.manifest.assets.find((a) => a.id === id)?.url;
    const asset = url && this.store.asset(url.split('/').at(-1) ?? '');
    if (!asset || !existsSync(asset.file)) return null;
    type Shape = { geometry: { type: string; coordinates: unknown } };
    const { features } = JSON.parse(readFileSync(asset.file, 'utf8')) as { features: Shape[] };
    return features.flatMap(({ geometry }) =>
      geometry.type === 'Polygon'
        ? (geometry.coordinates as LonLat[][])
        : (geometry.coordinates as LonLat[][][]).flat(),
    );
  }
}

export function tr(text: I18nText | undefined, locale: Locale): string {
  return text?.[locale] ?? text?.en ?? '';
}

export const isStory = (record: RecordSummary | RecordDetail['record']) => record.kind === 'story';

function pathOf({ record }: RecordDetail): string | null {
  const [space, name] = record.id.split(':');
  if (isStory(record)) return `stories/${space}/${name}`;
  // States and armies are named on the pages of what they did. Alone they say nothing yet.
  return record.kind.startsWith('actor') ? null : `events/${space}/${name}`;
}

function words({ record }: RecordDetail): number {
  const { narrative, story } = record.components;
  const texts = [
    record.summary?.en,
    narrative?.body.en,
    narrative?.significance?.en,
    ...(story?.steps.map((s) => s.text.en) ?? []),
  ];
  return texts.join(' ').split(/\s+/).filter(Boolean).length;
}

/** Opens the app at this record. The language goes along, so nobody lands in the other one. */
export function atlasLink(locale: Locale, options: Record<string, string> = {}): string {
  const parts = Object.entries({ lang: locale, ...options }).map(([k, v]) => `${k}=${v}`);
  return `/atlas#${parts.join('&')}`;
}
