const SLOW = 1 / 33;
const FAST = 1 / 54;
/** Seconds without movement until the picture gets all its pixels back. */
const REST = 0.4;

/**
 * Trades sharpness for smoothness while something moves. A dense screen has pixels to spare,
 * so a device that cannot keep up gets fewer of them instead of a stuttering globe.
 * Whoever stops to look sees everything sharp, and no screen shows less than its own pixels:
 * names would blur, and a slow device hardly gets faster by it. A picture without names in it
 * may say that it can do with `least` of them.
 */
export class Quality {
  ratio: number;
  /** What the device can move, as far as we know. */
  #limit = Number.POSITIVE_INFINITY;
  /** Frames that have to run smoothly before more pixels are tried. Grows with every failure. */
  #patience = 300;
  #sum = 0;
  #frames = 0;
  #rest = 0;

  readonly #least: number;

  constructor(devicePixelRatio: number, least = 1) {
    this.#least = least;
    this.ratio = best(devicePixelRatio);
  }

  /** Takes the seconds since the last frame and returns the pixel ratio for the next one. */
  measure(seconds: number, moving: boolean, devicePixelRatio: number): number {
    const top = best(devicePixelRatio);
    if (moving) {
      this.#rest = 0;
      this.#judge(seconds, top);
      this.ratio = Math.min(top, this.#limit);
    } else {
      this.#rest += seconds;
      this.#restart();
      // Between two pushes of a hand the picture should not change.
      this.ratio = this.#rest >= REST ? top : Math.min(top, this.ratio);
    }
    return this.ratio;
  }

  #judge(seconds: number, top: number): void {
    // A hidden tab or a shader being compiled says nothing about the device.
    if (seconds > 0.4) return;
    this.#sum += seconds;
    this.#frames++;
    const mean = this.#sum / this.#frames;
    if (this.#frames >= 40 && mean > SLOW) {
      this.#limit = Math.max(Math.min(this.#least, top), Math.min(top, this.#limit) * 0.8);
      this.#patience = Math.min(5000, this.#patience * 2);
      this.#restart();
    } else if (this.#frames >= this.#patience) {
      if (mean < FAST) this.#limit = Math.min(top, this.#limit * 1.25);
      this.#restart();
    }
  }

  #restart(): void {
    this.#sum = 0;
    this.#frames = 0;
  }
}

/** Beyond two pixels per point nobody sees the difference, but every GPU feels it. */
const best = (devicePixelRatio: number) => Math.min(2, devicePixelRatio);
