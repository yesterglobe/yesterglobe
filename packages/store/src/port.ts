import type { Instant } from '@atlas/chronology';
import type { Manifest, RecordDetail, RecordSummary } from '@atlas/format';

export interface WindowQuery {
  from: Instant;
  to: Instant;
  /** west, south, east, north */
  bbox?: [number, number, number, number];
  minSalience?: number;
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
  search(text: string, limit?: number): RecordSummary[];
  asset(name: string): StoredAsset | null;
  /** True if a record of the atlas uses this file from Wikimedia Commons. */
  usesMedia(file: string): boolean;
  close(): void;
}
