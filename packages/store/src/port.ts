import type { Instant } from '@atlas/chronology';
import type { AtlasRecord, Manifest, RecordDetail, RecordSummary } from '@atlas/format';

export interface WindowQuery {
  from: Instant;
  to: Instant;
  /** west, south, east, north */
  bbox?: [number, number, number, number];
  minSalience?: number;
  /** A kind and everything below it: "event" also means "event.battle". */
  kind?: string;
  limit?: number;
}

export interface StoredAsset {
  file: string;
  mime: string;
  /** Whether a Brotli version lies next to it. */
  packed: boolean;
}

/**
 * All the API needs to know about storage. SQLite is the only implementation today;
 * a PostGIS one can take its place without a change anywhere else.
 */
export interface AtlasStore {
  manifest(): Manifest;
  window(query: WindowQuery): RecordSummary[];
  record(id: string): RecordDetail | null;
  /** All records of a dataset as they were written, in the order of time. */
  documents(dataset: string): AtlasRecord[];
  search(text: string, limit?: number): RecordSummary[];
  asset(name: string): StoredAsset | null;
  /** True if a record of the atlas uses this file from Wikimedia Commons. */
  usesMedia(file: string): boolean;
  close(): void;
}
