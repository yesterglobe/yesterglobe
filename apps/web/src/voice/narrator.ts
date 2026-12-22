import type { Locale } from '@atlas/chronology';
import { Observable } from '../engine/emitter.ts';
import { DeviceVoice, type Line, RecordedVoice } from './voice.ts';

export interface Position {
  sentence: number;
  /** -1 between two sentences. */
  word: number;
}

/** Seconds of silence before a sentence, a paragraph and the first word of a page. */
const BREATH = 0.55;
const PARAGRAPH = 0.85;
const START = 0.6;

const KEY = 'yesterglobe:voice';
const remembered = () => {
  try {
    return localStorage.getItem(KEY) === 'on';
  } catch {
    return false;
  }
};

/** Reads stories aloud, sentence by sentence, and says where it is. */
export class Narrator {
  /** Whether the listener wants to hear anything. Kept for the next visit. */
  readonly wanted = new Observable(remembered());
  readonly position = new Observable<Position>({ sentence: 0, word: -1 });

  readonly #recorded: Pick<RecordedVoice, 'say' | 'prepare' | 'wake'>;
  readonly #device: Pick<DeviceVoice, 'say' | 'locales'>;

  constructor(
    recorded: Pick<RecordedVoice, 'say' | 'prepare' | 'wake'>,
    device: Pick<DeviceVoice, 'say' | 'locales'>,
  ) {
    this.#recorded = recorded;
    this.#device = device;
  }

  /** The languages for which the device itself has a voice. */
  get deviceLocales(): Observable<readonly Locale[]> {
    return this.#device.locales;
  }

  /** Call this when someone clicks, or the browser will not allow any sound. */
  wake(): void {
    if (this.wanted.get()) this.#recorded.wake();
  }

  want(wanted: boolean): void {
    this.wanted.set(wanted);
    this.wake();
    try {
      localStorage.setItem(KEY, wanted ? 'on' : 'off');
    } catch {
      // Private windows may refuse. Then it lasts for this visit only.
    }
  }

  rewind(): void {
    this.position.set({ sentence: 0, word: -1 });
  }

  /**
   * Reads from the current sentence to the end. Returns a way to stop; the next call begins
   * with the sentence that was interrupted.
   */
  read(lines: readonly Line[], done: () => void): () => void {
    let stop = () => {};
    const next = (sentence: number, wait: number) => {
      this.position.set({ sentence, word: -1 });
      const line = lines[sentence];
      if (!line) return done();
      for (const { recording } of lines.slice(sentence, sentence + 3))
        if (recording) this.#recorded.prepare(recording).catch(() => {});
      const timer = setTimeout(() => {
        const voice = line.recording ? this.#recorded : this.#device;
        stop = voice.say(line, {
          word: (word) => {
            if (this.position.get().word !== word) this.position.set({ sentence, word });
          },
          done: () => next(sentence + 1, lines[sentence + 1]?.opens ? PARAGRAPH : BREATH),
        });
      }, wait * 1000);
      stop = () => clearTimeout(timer);
    };
    next(Math.min(this.position.get().sentence, lines.length), START);
    return () => stop();
  }
}

export const narrator = new Narrator(new RecordedVoice(), new DeviceVoice());
