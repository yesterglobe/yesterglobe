import type { HistoricalDate, Instant, Locale, Precision } from '@atlas/chronology';
import type { ComponentName } from './components/index.ts';
import type { Dataset, Kind, Presentation, Source, VoiceModel } from './dataset.ts';
import type { ConfidenceLevel, I18nText, LonLat } from './primitives.ts';
import type { AtlasRecord } from './record.ts';

/** The contract between the API and any client. */

/** Enough to place, draw and list a record without loading all of it. */
export interface RecordSummary {
  id: string;
  kind: string;
  title: I18nText;
  start: Instant;
  end: Instant;
  /** Of the start; nothing should be displayed more precisely than it is known. */
  precision: Precision;
  salience: number;
  confidence: ConfidenceLevel;
  at: LonLat | null;
  dataset: string;
  has: ComponentName[];
}

export interface RecordDetail {
  record: AtlasRecord;
  summary: RecordSummary;
  /** `null` for the end of something that is still going on. */
  time: { start: HistoricalDate; end: HistoricalDate | null };
  sources: Record<string, Source>;
  /** Records this one points to, or that point to it. */
  related: { type: string; direction: 'out' | 'in'; record: RecordSummary }[];
  /** Where it is written down, relative to the repository. */
  file: string;
  dataset: Pick<Dataset, 'id' | 'title' | 'license' | 'attribution' | 'homepage' | 'origin'>;
  voice?: StoryVoice;
}

/**
 * Recordings of a story: by language, step and sentence, in the order of `page()` from
 * @atlas/speech. `null` where a sentence has not been recorded.
 */
export type StoryVoice = Record<Locale, (string | null)[][]>;

export interface AssetInfo {
  id: string;
  type: 'territories' | 'front' | 'weather' | 'basemap' | 'scene' | 'voyage' | 'sinking';
  url: string;
  bytes: number;
  start: Instant | null;
  end: Instant | null;
  /** Of a scene: levels of zoom that a story about it adds to its views. */
  closer?: number;
}

export interface Manifest {
  format: string;
  /** Changes with every build that changes content. */
  revision: string;
  extent: { start: Instant; end: Instant };
  counts: { records: number; territories: number };
  kinds: Record<string, Kind>;
  presentation: Presentation;
  datasets: Omit<Dataset, 'contents'>[];
  assets: AssetInfo[];
  /** Guided stories, offered on the start page. */
  stories: RecordSummary[];
  voices: Record<Locale, Pick<VoiceModel, 'name' | 'license' | 'attribution' | 'homepage'>>;
  /** Number of records per time bucket; the timeline draws its relief from it. */
  density: { start: Instant; end: Instant; counts: number[] };
  /** Page about the operator of this server and about privacy, if there is one. */
  legal?: string;
}

/** Meta of the "territories" pack; see compiler/src/build/territories.ts for the blocks. */
export interface TerritoriesMeta {
  bits: number;
  arcs: number;
  parts: number;
  rows: number;
  /** One entry per name: a state that changes its name appears once for each, with the same key. */
  entities: {
    key: string;
    name: I18nText;
    wikidata?: string;
    color: string;
    dataset: string;
    /** Rows of datasets with a higher priority are drawn on top. */
    priority: number;
    /** Only a part of the state with this key, such as Virginia. The state has rows of its own. */
    part?: true;
    /** The land of a people. It lies across the borders of states and is no state itself. */
    people?: true;
  }[];
}

export interface FrontMeta {
  record: string;
  actor: string;
  /** Mercator bounds of the field, 0..1. */
  bounds: [number, number, number, number];
  width: number;
  height: number;
  /** How finely the field counts time. */
  unitsPerDay: number;
  start: Instant;
  /** The first day of the war it belongs to, which can lie in an earlier group of fronts. */
  since: Instant;
  /** Another group takes over where this one ends, so the line does not fade. */
  passes: boolean;
  /** When the front came to rest for good. What it had not reached by then it never takes. */
  rest: Instant;
  /** Until when its result stays on the map. */
  end: Instant;
  /** `at` is the day whose borders the front moves in. */
  theatre: { dataset: string; entities: string[]; at: Instant };
  /** The colour of what it took, in each of the countries of `theatre.entities`. */
  colors: string[];
  /** Wins back land instead of conquering it: counts only where an opponent had come before. */
  regains: boolean;
  /** The dated places the front was computed from, with the colours before and after that day. */
  places: { name: string; at: LonLat; t: Instant; before: string; after: string }[];
}

export interface WeatherMeta {
  start: Instant;
  days: number;
  width: number;
  height: number;
  /** Metres per second per unit for the wind blocks. */
  windScale: number;
}

export const FORMAT_VERSION = '1.0';
