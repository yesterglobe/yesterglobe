import type { Instant, Locale } from '@atlas/chronology';
import type { I18nText, SinkingFile, VoyageFile } from '@atlas/format';
import type { Frame } from './layer.ts';

/** What text covers at the edges of the picture, in pixels. */
export interface Inset {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** Clocks that went by a time of their own, and sometimes a calendar too. */
export interface Zone {
  /** How far they were ahead of Greenwich. */
  minutes: number;
  name: I18nText;
  /** Days that the calendar there was ahead of ours. */
  days?: number;
}

/** What somebody has gone on board of. */
export type Ship = { type: 'voyage'; file: VoyageFile } | { type: 'sinking'; file: SinkingFile };

/**
 * A scene that leaves the map. It has a canvas of its own above it and a camera of its own, and
 * takes nothing from the atlas but the time.
 */
export interface Passage {
  readonly ship: Ship;
  readonly zone: Zone | null;
  /** The second in which something happened. */
  readonly log: readonly { t: number }[];
  readonly aboard: boolean;
  /** Something of it can be seen, or nothing of the map any more. */
  readonly visible: boolean;
  readonly covers: boolean;
  seconds(now: Instant): number;
  instant(t: number): Instant;
  /** The part that is played at a moment, always the same object. */
  part(now: Instant): { pace: number };
  /** `pace` is how many of its seconds will pass in one, for whoever knows it already. */
  board(pace?: number): void;
  leave(): void;
  dispose(): void;
  update(frame: Frame, elapsed: number, inset: Inset, locale: Locale): void;
  /** Reads the instruments. */
  measure(now: Instant): void;
}
