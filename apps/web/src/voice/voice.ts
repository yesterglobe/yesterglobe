import type { Locale } from '@atlas/chronology';
import { duration, type Sentence, wordAt, wordAtLetter } from '@atlas/speech';
import { Observable } from '../engine/emitter.ts';

export interface Progress {
  word: (index: number) => void;
  done: () => void;
}

export interface Line {
  sentence: Sentence;
  locale: Locale;
  /** Address of the recording, if there is one. */
  recording?: string | null | undefined;
  /** Begins a paragraph, so the voice takes a little longer before it. */
  opens?: boolean;
}

/** Something that can say a sentence aloud. */
export interface Voice {
  /** Says one sentence and returns a way to stop it. After that nothing is reported any more. */
  say(line: Line, on: Progress): () => void;
}

/** Moves through a sentence at the pace of a voice, without a sound. */
export function pace(sentence: Sentence, on: Progress, from = 0): () => void {
  const seconds = duration(sentence);
  const begin = performance.now() - from * seconds * 1000;
  const timer = setInterval(() => {
    const share = (performance.now() - begin) / 1000 / seconds;
    if (share < 1) return on.word(wordAt(sentence, share));
    clearInterval(timer);
    on.done();
  }, 60);
  return () => clearInterval(timer);
}

/** Plays the recordings of the atlas. */
export class RecordedVoice implements Voice {
  #context: AudioContext | null = null;
  #sounds = new Map<string, Promise<AudioBuffer>>();

  /** Browsers only allow sound that begins with a click or a key. Call this in its handler. */
  wake(): void {
    this.#context ??= new AudioContext();
    if (this.#context.state !== 'running') void this.#context.resume();
  }

  /** Loads a recording ahead of time, so that the next sentence follows without a gap. */
  prepare(url: string): Promise<AudioBuffer> {
    this.#context ??= new AudioContext();
    const context = this.#context;
    let sound = this.#sounds.get(url);
    if (!sound) {
      sound = fetch(url).then(async (response) => {
        if (!response.ok) throw new Error(`${response.status} for ${url}`);
        return context.decodeAudioData(await response.arrayBuffer());
      });
      // A failure is forgotten, so that the next attempt asks again.
      sound.catch(() => this.#sounds.delete(url));
      this.#sounds.set(url, sound);
      const [oldest] = this.#sounds.keys();
      if (oldest && this.#sounds.size > 12) this.#sounds.delete(oldest);
    }
    return sound;
  }

  say({ sentence, recording }: Line, on: Progress): () => void {
    let over = false;
    let stop = () => {};
    const play = async () => {
      if (!recording) throw new Error('nothing recorded');
      const buffer = await this.prepare(recording);
      const context = this.#context as AudioContext;
      if (context.state !== 'running')
        await Promise.race([context.resume(), new Promise((resolve) => setTimeout(resolve, 800))]);
      if (over) return;
      if (context.state !== 'running') throw new Error('the browser allows no sound yet');
      const source = context.createBufferSource();
      const volume = context.createGain();
      source.buffer = buffer;
      source.connect(volume).connect(context.destination);
      const begin = context.currentTime;
      const timer = setInterval(() => {
        const share = (context.currentTime - begin) / buffer.duration;
        on.word(wordAt(sentence, Math.min(share, 1)));
      }, 60);
      source.onended = () => {
        clearInterval(timer);
        if (!over) on.done();
      };
      source.start();
      stop = () => {
        // Cut off at once, a voice would click.
        volume.gain.setTargetAtTime(0, context.currentTime, 0.015);
        source.stop(context.currentTime + 0.1);
        clearInterval(timer);
      };
    };
    play().catch(() => {
      // Without sound the captions carry on alone.
      if (!over) stop = pace(sentence, on);
    });
    return () => {
      over = true;
      stop();
    };
  }
}

const languageOf = (voice: SpeechSynthesisVoice) => voice.lang.slice(0, 2).toLowerCase();
const GOOD = /natural|neural|enhanced|premium|siri/i;

/**
 * The voices of the device. Voices that send the text to the maker of the browser are left
 * out: visitors only talk to us.
 */
export class DeviceVoice implements Voice {
  readonly locales = new Observable<readonly Locale[]>([]);
  readonly #synth: SpeechSynthesis | undefined;
  #voices: SpeechSynthesisVoice[] = [];
  /** Chrome forgets to report the end of an utterance that nobody holds on to. */
  #current: SpeechSynthesisUtterance | null = null;

  constructor(synth: SpeechSynthesis | undefined = globalThis.speechSynthesis) {
    this.#synth = synth;
    if (!synth) return;
    const read = () => {
      this.#voices = synth.getVoices().filter((voice) => voice.localService);
      const known = (['de', 'en'] as const).filter((l) => this.#best(l));
      if (known.join() !== this.locales.get().join()) this.locales.set(known);
    };
    read();
    synth.addEventListener?.('voiceschanged', read);
  }

  #best(locale: Locale): SpeechSynthesisVoice | undefined {
    const fitting = this.#voices.filter((voice) => languageOf(voice) === locale);
    return (
      fitting.find((voice) => GOOD.test(voice.name)) ??
      fitting.find((voice) => voice.default) ??
      fitting[0]
    );
  }

  say({ sentence, locale }: Line, on: Progress): () => void {
    const synth = this.#synth;
    const voice = this.#best(locale);
    if (!synth || !voice) return pace(sentence, on);

    const utterance = new SpeechSynthesisUtterance(sentence.spoken);
    utterance.voice = voice;
    utterance.lang = voice.lang;
    utterance.rate = 0.95;
    this.#current = utterance;

    let stopPace = () => {};
    let over = false;
    const finish = (report: boolean) => {
      if (over) return;
      over = true;
      stopPace();
      clearTimeout(watchdog);
      if (this.#current === utterance) this.#current = null;
      if (report) on.done();
    };
    // If the voice fails or falls silent, the captions carry on alone.
    const alone = () => {
      if (over) return;
      stopPace();
      clearTimeout(watchdog);
      stopPace = pace(sentence, { word: on.word, done: () => finish(true) });
    };
    const watchdog = setTimeout(
      () => {
        synth.cancel();
        finish(true);
      },
      (duration(sentence) * 2.5 + 6) * 1000,
    );
    utterance.onstart = () => {
      if (over) return;
      // Not every voice says where it is. Until one does, the pace is a good guess.
      stopPace = pace(sentence, { word: on.word, done: () => {} });
    };
    utterance.onboundary = (event) => {
      if (over || event.name === 'sentence') return;
      stopPace();
      on.word(wordAtLetter(sentence, event.charIndex));
    };
    utterance.onend = () => finish(true);
    utterance.onerror = alone;
    synth.speak(utterance);
    return () => {
      finish(false);
      synth.cancel();
    };
  }
}
