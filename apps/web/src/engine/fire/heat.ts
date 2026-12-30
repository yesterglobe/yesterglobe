import type { FireFile } from '@atlas/format';
import { NEVER } from './hours.ts';

/** Hours after which a house has caught fire, burns as high as it will, and has fallen in. */
export const LIFE = { rises: 0.4, falls: 2.2, out: 5 } as const;

/** Metres of a square of light, and how far the light reaches beyond the fire. */
const STEP = 24;
const MARGIN = 480;

/** How strongly something burns that caught fire `age` hours ago, from 0 to 1. */
export function burning(age: number): number {
  if (age <= 0 || age >= LIFE.out) return 0;
  if (age < LIFE.rises) return age / LIFE.rises;
  if (age < LIFE.falls) return 1;
  const left = (LIFE.out - age) / (LIFE.out - LIFE.falls);
  return left * left;
}

/**
 * The light of the fire over the whole city, as a picture with few pixels. It is worked out anew
 * whenever the clock has moved: near light, light from far away, and what burns right here.
 */
export class Heat {
  readonly west: number;
  readonly north: number;
  readonly columns: number;
  readonly rows: number;
  readonly step = STEP;
  readonly pixels: Uint8Array<ArrayBuffer>;
  /** Hours at which each piece of the ground caught fire, four to a square. */
  readonly #hours: { square: number; hour: number }[] = [];
  readonly #here: Float32Array;
  readonly #near: Float32Array;
  readonly #far: Float32Array;
  readonly #row: Float32Array;

  constructor({ field }: FireFile) {
    const rows = field.minutes.length / field.columns;
    this.west = field.west - MARGIN;
    this.north = field.north - MARGIN;
    this.columns = Math.ceil((field.columns * field.step + 2 * MARGIN) / STEP);
    this.rows = Math.ceil((rows * field.step + 2 * MARGIN) / STEP);
    const size = this.columns * this.rows;
    this.pixels = new Uint8Array(size * 4);
    this.#here = new Float32Array(size);
    this.#near = new Float32Array(size);
    this.#far = new Float32Array(size);
    this.#row = new Float32Array(Math.max(this.columns, this.rows));
    for (const [i, minute] of field.minutes.entries()) {
      if (minute === NEVER) continue;
      const x = field.west + ((i % field.columns) + 0.5) * field.step - this.west;
      const y = field.north + (Math.floor(i / field.columns) + 0.5) * field.step - this.north;
      const square = Math.floor(y / STEP) * this.columns + Math.floor(x / STEP);
      this.#hours.push({ square, hour: minute / 60 });
    }
  }

  /** Red is near light, green light from far away, blue what burns here. */
  at(now: number): void {
    const [here, near, far] = [this.#here, this.#near, this.#far];
    here.fill(0);
    for (const { square, hour } of this.#hours)
      here[square] = (here[square] ?? 0) + burning(now - hour) / 4;
    near.set(here);
    this.#blur(near, 2);
    this.#blur(near, 1);
    far.set(near);
    this.#blur(far, 7);
    this.#blur(far, 6);
    for (let i = 0; i < here.length; i++) {
      this.pixels[i * 4] = 255 * Math.min(1, (near[i] ?? 0) * 1.25);
      this.pixels[i * 4 + 1] = 255 * Math.min(1, (far[i] ?? 0) * 3);
      this.pixels[i * 4 + 2] = 255 * Math.min(1, here[i] ?? 0);
      this.pixels[i * 4 + 3] = 255;
    }
  }

  /** The average over a box, first along the rows, then along the columns. */
  #blur(field: Float32Array, reach: number): void {
    const { columns, rows } = this;
    for (let y = 0; y < rows; y++) this.#slide(field, y * columns, 1, columns, reach);
    for (let x = 0; x < columns; x++) this.#slide(field, x, columns, rows, reach);
  }
  #slide(field: Float32Array, first: number, stride: number, count: number, reach: number): void {
    const row = this.#row;
    let sum = 0;
    for (let i = 0; i < count; i++) row[i] = field[first + i * stride] ?? 0;
    for (let i = -reach; i < count; i++) {
      if (i + reach < count) sum += row[i + reach] ?? 0;
      if (i - reach - 1 >= 0) sum -= row[i - reach - 1] ?? 0;
      if (i >= 0) field[first + i * stride] = Math.max(0, sum) / (2 * reach + 1);
    }
  }
}
