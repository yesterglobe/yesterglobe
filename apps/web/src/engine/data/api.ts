import type { Instant, parseSpan } from '@atlas/chronology';
import type {
  AssetInfo,
  Manifest,
  RecordDetail,
  RecordSummary,
  SceneFile,
  SinkingFile,
  VoyageFile,
} from '@atlas/format';
import { decodePack, type Pack } from '@atlas/format/pack';

async function get(url: string, signal?: AbortSignal): Promise<Response> {
  const response = await fetch(url, signal ? { signal } : {});
  if (!response.ok) throw new Error(`${response.status} for ${url}`);
  return response;
}

export interface Article {
  title: string;
  extract: string;
  url: string;
  license: string;
  picture: { file: string; credit: string; license: string } | null;
}

export const api = {
  async manifest(): Promise<Manifest> {
    return (await get('/v1/manifest')).json() as Promise<Manifest>;
  },
  async pack<M>(asset: AssetInfo): Promise<Pack<M>> {
    return decodePack<M>(await (await get(asset.url)).arrayBuffer());
  },
  async scene(asset: AssetInfo): Promise<SceneFile> {
    return (await get(asset.url)).json() as Promise<SceneFile>;
  },
  async voyage(asset: AssetInfo): Promise<VoyageFile> {
    return (await get(asset.url)).json() as Promise<VoyageFile>;
  },
  async sinking(asset: AssetInfo): Promise<SinkingFile> {
    return (await get(asset.url)).json() as Promise<SinkingFile>;
  },
  async window(from: Instant, to: Instant, salience: number): Promise<RecordSummary[]> {
    const body = await (await get(`/v1/records?from=${from}&to=${to}&salience=${salience}`)).json();
    return (body as { records: RecordSummary[] }).records;
  },
  async record(id: string): Promise<RecordDetail> {
    return (await get(`/v1/records/${encodeURIComponent(id)}`)).json() as Promise<RecordDetail>;
  },
  async article(id: string, lang: string, signal: AbortSignal): Promise<Article> {
    return (
      await get(`/v1/records/${encodeURIComponent(id)}/article?lang=${lang}`, signal)
    ).json() as Promise<Article>;
  },
  async search(text: string, signal: AbortSignal): Promise<RecordSummary[]> {
    const body = await (await get(`/v1/search?q=${encodeURIComponent(text)}`, signal)).json();
    return (body as { records: RecordSummary[] }).records;
  },
};

export type SpanInput = Parameters<typeof parseSpan>[0];

const DAYS_PER_YEAR = 365.2425;
const ORIGIN = -8192 * DAYS_PER_YEAR;
const WHOLE = 16384 * DAYS_PER_YEAR;

/**
 * Time tiles: what map tiles are to space. Level 0 covers everything and holds only
 * what changed the world; each level halves the span and lets smaller events in. A
 * client therefore always holds about as many records as it can show.
 */
const LEVELS = [
  { level: 1, salience: 5 },
  { level: 3, salience: 4 },
  { level: 5, salience: 3 },
  { level: 7, salience: 2 },
  { level: 9, salience: 1 },
] as const;

export class RecordIndex {
  readonly records = new Map<string, RecordSummary>();
  #tiles = new Set<string>();
  #onChange: () => void;

  constructor(onChange: () => void) {
    this.#onChange = onChange;
  }

  /** Makes sure everything visible between two moments is loaded or on its way. */
  request(from: Instant, to: Instant): void {
    const span = Math.max(1, to - from);
    for (const { level, salience } of LEVELS) {
      const size = WHOLE / 2 ** level;
      // Coarse levels always load; fine ones only once the window is about one tile wide.
      if (salience < 5 && span > size * 1.5) break;
      const first = Math.floor((from - ORIGIN) / size);
      const last = Math.floor((to - ORIGIN) / size);
      for (let i = first; i <= last; i++) void this.#load(level, i, salience);
    }
  }

  async #load(level: number, index: number, salience: number): Promise<void> {
    const key = `${level}/${index}`;
    if (this.#tiles.has(key)) return;
    this.#tiles.add(key);
    const size = WHOLE / 2 ** level;
    try {
      const from = ORIGIN + index * size;
      const found = await api.window(from, from + size, salience);
      for (const record of found) this.records.set(record.id, record);
      if (found.length > 0) this.#onChange();
    } catch {
      this.#tiles.delete(key);
    }
  }
}
