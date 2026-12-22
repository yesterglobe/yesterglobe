import type { Locale } from '@atlas/chronology';
import type { Script } from '@atlas/speech';
import { Observable } from '../engine/emitter.ts';
import { DeviceVoice, type Voice } from './voice.ts';

export interface Position {
  sentence: number;
  /** -1 between two sentences. */
  word: number;
}

/** Seconds of silence before a sentence. */
const BREATH = 0.25;
const START = 0.6;

const KEY = 'yesterglobe:voice';
const remembered = () => {
  try {
    return localStorage.getItem(KEY) === 'on';
  } catch {
    return false;
  }
};

/** Reads scripts aloud, sentence by sentence, and says where it is. */
export class Narrator {
  /** Whether the listener wants to hear anything. Kept for the next visit. */
  readonly wanted = new Observable(remembered());
  readonly position = new Observable<Position>({ sentence: 0, word: -1 });

  readonly voice: Voice;

  constructor(voice: Voice) {
    this.voice = voice;
  }

  want(wanted: boolean): void {
    this.wanted.set(wanted);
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
  read(script: Script, locale: Locale, done: () => void): () => void {
    let stop = () => {};
    const next = (sentence: number, wait: number) => {
      this.position.set({ sentence, word: -1 });
      const text = script[sentence];
      if (!text) return done();
      const timer = setTimeout(() => {
        stop = this.voice.say(text, locale, {
          word: (word) => {
            if (this.position.get().word !== word) this.position.set({ sentence, word });
          },
          done: () => next(sentence + 1, BREATH),
        });
      }, wait * 1000);
      stop = () => clearTimeout(timer);
    };
    next(Math.min(this.position.get().sentence, script.length), START);
    return () => stop();
  }
}

export const narrator = new Narrator(new DeviceVoice());
