import type { Instant } from '@atlas/chronology';
import { SHORTEST, spanOf, type TimeWindow } from '../engine/window.ts';

/** Pixels that the frame takes for a single day, and how many more it gains on the way up. */
const LEAST = 14;
const LENS = 44;

const clamp = (x: number, low = 0, high = 1) => Math.max(low, Math.min(high, x));

/**
 * The strip below the timeline holds all of history, with a frame around what the timeline shows.
 * True to scale a year would be a fifth of a pixel wide, too small to see or to take hold of. The
 * frame is therefore a lens: a little larger than what it surrounds, always wide enough for a finger,
 * and wider with every step of the zoom. The rest of the strip moves together by the same amount.
 */
export class Navigator {
  readonly x: number;
  readonly width: number;
  #window: TimeWindow;
  #extent: TimeWindow;
  #strip: number;

  /** `slip` moves the frame away from its place, by pixels, while a hand holds one of its edges. */
  constructor(window: TimeWindow, extent: TimeWindow, strip: number, slip = 0) {
    this.#window = window;
    this.#extent = extent;
    this.#strip = strip;
    this.width = this.#widthOf(spanOf(window));
    const free = spanOf(extent) - spanOf(window);
    const share = free > 0 ? clamp((window.start - extent.start) / free) : 0;
    this.x = clamp(share * (strip - this.width) + slip, 0, strip - this.width);
  }

  /** Right edge of the frame. */
  get end(): number {
    return this.x + this.width;
  }

  xOf(t: Instant): number {
    const { start, end } = this.#window;
    if (t < start) return scale(t, this.#extent.start, start, 0, this.x);
    if (t > end) return scale(t, end, this.#extent.end, this.end, this.#strip);
    return scale(t, start, end, this.x, this.end);
  }
  timeAt(x: number): Instant {
    const { start, end } = this.#window;
    if (x < this.x) return scale(x, 0, this.x, this.#extent.start, start);
    if (x > this.end) return scale(x, this.end, this.#strip, end, this.#extent.end);
    return scale(x, this.x, this.end, start, end);
  }

  /** The window after its frame has been moved, so that it begins at `x`. */
  moved(x: number): TimeWindow {
    const span = spanOf(this.#window);
    const free = spanOf(this.#extent) - span;
    if (free <= 0) return this.#window;
    const start = this.#extent.start + clamp(x / (this.#strip - this.width)) * free;
    return { start, end: start + span };
  }

  /** The window after one edge of its frame has been pulled to `x`. The other edge keeps its date. */
  stretched(edge: 'start' | 'end', x: number): TimeWindow {
    const { start, end } = this.#window;
    const most = edge === 'start' ? end - this.#extent.start : this.#extent.end - start;
    const width = edge === 'start' ? this.end - x : x - this.x;
    // At the very end of the strip the hand means the end of history.
    const span =
      x <= 0 || x >= this.#strip ? most : Math.max(SHORTEST, Math.min(most, this.#spanOf(width)));
    return edge === 'start' ? { start: end - span, end } : { start, end: start + span };
  }

  #widthOf(span: number): number {
    const whole = spanOf(this.#extent);
    const depth = clamp(Math.log(span / SHORTEST) / Math.log(whole / SHORTEST));
    return LEAST + LENS * depth + (this.#strip - LEAST - LENS) * clamp(span / whole);
  }
  /** The other way round there is no formula, but a longer span is always wider. */
  #spanOf(width: number): number {
    let low = Math.log(SHORTEST);
    let high = Math.log(spanOf(this.#extent));
    for (let i = 0; i < 40; i++) {
      const middle = (low + high) / 2;
      if (this.#widthOf(Math.exp(middle)) < width) low = middle;
      else high = middle;
    }
    return Math.exp(low);
  }
}

function scale(v: number, a: number, b: number, from: number, to: number): number {
  return b > a ? from + clamp((v - a) / (b - a)) * (to - from) : from;
}
