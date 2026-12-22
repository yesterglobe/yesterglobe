const SLOW = 1 / 33;
const FAST = 1 / 54;

/**
 * Trades sharpness for smoothness. Movement tells more than pixels do, so a device
 * that cannot keep up gets a lower resolution instead of a stuttering globe.
 */
export class Quality {
  readonly best: number;
  ratio: number;
  #failed = Number.POSITIVE_INFINITY;
  #sum = 0;
  #frames = 0;

  constructor(devicePixelRatio: number) {
    // Beyond two pixels per point nobody sees the difference, but every GPU feels it.
    this.best = Math.min(2, devicePixelRatio);
    this.ratio = this.best;
  }

  /** Takes the seconds since the last frame. Returns a new pixel ratio when it is time for one. */
  measure(seconds: number): number | null {
    // A hidden tab or a shader being compiled says nothing about the device.
    if (seconds > 0.4) return null;
    this.#sum += seconds;
    this.#frames++;
    const mean = this.#sum / this.#frames;
    if (this.#frames >= 40 && mean > SLOW) {
      this.#failed = this.ratio;
      return this.#set(Math.max(this.best * 0.5, this.ratio * 0.8));
    }
    if (this.#frames >= 300) {
      const next = Math.min(this.best, this.ratio * 1.25);
      // What was too much once is not tried again.
      if (mean < FAST && next < this.#failed * 0.99) return this.#set(next);
      this.#sum = 0;
      this.#frames = 0;
    }
    return null;
  }

  #set(ratio: number): number | null {
    this.#sum = 0;
    this.#frames = 0;
    if (ratio === this.ratio) return null;
    this.ratio = ratio;
    return ratio;
  }
}
