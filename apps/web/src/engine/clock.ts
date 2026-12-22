import type { Instant } from '@atlas/chronology';
import { Observable } from './emitter.ts';

export interface ClockState {
  playing: boolean;
  /** Days of history per second of viewing. */
  rate: number;
  /** Playback stays inside this range and starts over at its end. */
  loop: { start: Instant; end: Instant } | null;
}

/**
 * The one source of time. Layers read `now` every frame; the interface subscribes to
 * `state`, which only changes when someone presses a button.
 */
export class Clock {
  now: Instant;
  readonly state: Observable<ClockState>;
  readonly extent: { start: Instant; end: Instant };
  #glide: {
    from: Instant;
    to: Instant;
    elapsed: number;
    seconds: number;
    done?: (() => void) | undefined;
  } | null = null;

  constructor(now: Instant, extent: { start: Instant; end: Instant }) {
    this.now = now;
    this.extent = extent;
    this.state = new Observable<ClockState>({ playing: false, rate: 365.25 * 20, loop: null });
  }

  /** Days per second at which time really moves right now, glides included. */
  get speed(): number {
    if (this.#glide) return Math.abs(this.#glide.to - this.#glide.from) / this.#glide.seconds;
    const { playing, rate } = this.state.get();
    return playing ? rate : 0;
  }
  get moving(): boolean {
    return this.#glide !== null || this.state.get().playing;
  }

  tick(seconds: number): void {
    const glide = this.#glide;
    if (glide) {
      glide.elapsed += seconds;
      const x = Math.min(1, glide.elapsed / glide.seconds);
      this.now = glide.from + (glide.to - glide.from) * x;
      if (x === 1) {
        this.#glide = null;
        glide.done?.();
      }
      return;
    }
    const { playing, rate, loop } = this.state.get();
    if (!playing) return;
    const range = loop ?? this.extent;
    const next = this.now + rate * seconds;
    if (next < range.end) this.now = Math.max(next, range.start);
    else if (loop) this.now = range.start;
    else {
      this.now = range.end;
      this.pause();
    }
  }

  play(): void {
    const range = this.state.get().loop ?? this.extent;
    if (this.now >= range.end - 1e-6 || this.now < range.start) this.now = range.start;
    this.#glide = null;
    this.state.update((s) => ({ ...s, playing: true }));
  }
  pause(): void {
    this.#glide = null;
    this.state.update((s) => ({ ...s, playing: false }));
  }
  toggle(): void {
    if (this.moving) this.pause();
    else this.play();
  }
  seek(time: Instant): void {
    this.#glide = null;
    this.now = Math.max(this.extent.start, Math.min(this.extent.end, time));
  }
  setRate(rate: number): void {
    this.state.update((s) => ({ ...s, rate }));
  }
  setLoop(loop: ClockState['loop']): void {
    this.state.update((s) => ({ ...s, loop }));
  }
  /** Runs through a span of time in a fixed number of seconds, at an even pace. */
  glide(from: Instant, to: Instant, seconds: number, done?: () => void): void {
    this.state.update((s) => ({ ...s, playing: false }));
    this.now = from;
    this.#glide = { from, to, seconds: Math.max(0.01, seconds), elapsed: 0, done };
  }
}
