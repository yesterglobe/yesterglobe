import { existsSync, readFileSync } from 'node:fs';
import type { Instant, Locale } from '@atlas/chronology';
import {
  type I18nText,
  type LonLat,
  type Manifest,
  type RecordDetail,
  type RecordSummary,
  Scene,
  type SceneFile,
} from '@atlas/format';
import { type AtlasStore, type Borders, openBorders } from '@atlas/store';
import { drawEruption } from './eruption.ts';
import { drawFire } from './fire.ts';
import { Cartographer } from './map.ts';
import { Memory } from './memory.ts';
import type { ShareImage } from './page.ts';
import { drawQuarter, type QuarterView } from './quarter.ts';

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
  /** How many records each dataset has. Counted once, because it means reading all of them. */
  readonly sizes = new Map<string, number>();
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
    const [sea, lakes] = [this.#rings('basemap-ocean-whole'), this.#rings('basemap-lakes')];
    this.#maps = this.borders && sea ? new Cartographer(this.borders, sea, lakes ?? []) : null;
    for (const dataset of this.manifest.datasets) {
      const documents = store.documents(dataset.id);
      this.sizes.set(dataset.id, documents.length);
      if (dataset.origin !== 'curated') continue;
      const entries: Entry[] = [];
      for (const { id } of documents) {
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
    return maps && this.#keep(key, () => draw(maps));
  }

  #keep(key: string, draw: () => string): () => string {
    return () => {
      let svg = this.#drawn.get(key);
      if (svg === undefined) {
        svg = draw();
        this.#drawn.set(key, svg, svg.length);
      }
      return svg;
    };
  }

  /**
   * The town of an outbreak, a fire or an eruption, at its end if no day is given. Without a view it
   * shows as much of it as makes sense. Null if a record has none.
   */
  quarter(
    key: string,
    record: RecordDetail['record'],
    view: QuarterView | null,
    t: Instant | null,
    locale: Locale,
    label: string,
  ): { draw: () => string; note: string; what: 'outbreak' | 'fire' | 'eruption' } | null {
    const scene = Scene.safeParse(record.components['x-scene']).data;
    const id = `scene-${record.id.replace(':', '-')}`;
    const told = scene?.outbreak ?? scene?.fire ?? scene?.eruption;
    if (!told || !this.#asset(id)) return null;
    const draw = this.#keep(key, () => {
      const file = this.#read(id) as SceneFile;
      const moment = t ?? file.end;
      if (file.eruption) return drawEruption(file, view, moment, locale, label);
      const around = view ?? { centre: record.components.place?.at ?? [0, 0], reach: 0.42 };
      return (file.fire ? drawFire : drawQuarter)(file, around, moment, locale, label);
    });
    const what = scene?.eruption ? 'eruption' : scene?.fire ? 'fire' : 'outbreak';
    return { draw, note: tr(told.note, locale), what };
  }

  /** The most specific picture there is for a page. */
  share(names: string[], alt: string): ShareImage {
    for (const name of names) {
      const src = this.#shares(name);
      if (src) return { src, alt, width: 1200, height: 630 };
    }
    return { src: '/site/icon-512.png', alt: 'Yesterglobe', width: 512, height: 512 };
  }

  /** Where the file of an asset lies. */
  #asset(id: string): string | null {
    const url = this.manifest.assets.find((a) => a.id === id)?.url;
    const asset = url && this.store.asset(url.split('/').at(-1) ?? '');
    return asset && existsSync(asset.file) ? asset.file : null;
  }

  #read(id: string): unknown {
    const file = this.#asset(id);
    return file && JSON.parse(readFileSync(file, 'utf8'));
  }

  #rings(id: string): LonLat[][] | null {
    type Shape = { geometry: { type: string; coordinates: unknown } };
    const shapes = this.#read(id) as { features: Shape[] } | null;
    if (!shapes) return null;
    const { features } = shapes;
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
