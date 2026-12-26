import type { Attitude, SinkingFile } from '@atlas/format';
import { type Axes, add, mul, outward, type Vec } from '../vector.ts';

const RAD = Math.PI / 180;

/** A number that is known at some moments, and glides between them without overshooting. */
export function gliding<K extends string>(
  rows: ({ t: number } & Record<K, number>)[],
  key: K,
): (t: number) => number {
  const t = rows.map((row) => row.t);
  const y = rows.map((row) => row[key]);
  const at = (list: number[], i: number) => list[i] ?? 0;
  const slopes = t.slice(1).map((b, i) => (at(y, i + 1) - at(y, i)) / Math.max(1e-6, b - at(t, i)));
  // After Fritsch and Carlson: where the slope turns around, the curve is level.
  const m = t.map((_, i) => {
    if (i === 0 || i === t.length - 1) return 0;
    const [a, b] = [at(slopes, i - 1), at(slopes, i)];
    if (a * b <= 0) return 0;
    const [h0, h1] = [at(t, i) - at(t, i - 1), at(t, i + 1) - at(t, i)];
    const [w0, w1] = [2 * h1 + h0, h1 + 2 * h0];
    return (w0 + w1) / (w0 / a + w1 / b);
  });
  return (now) => {
    const i = t.findLastIndex((x) => x <= now);
    if (i < 0) return at(y, 0);
    if (i >= t.length - 1) return at(y, t.length - 1);
    const h = at(t, i + 1) - at(t, i);
    const s = h > 0 ? (now - at(t, i)) / h : 1;
    return (
      (1 + 2 * s) * (1 - s) ** 2 * at(y, i) +
      s * (1 - s) ** 2 * h * at(m, i) +
      s * s * (3 - 2 * s) * at(y, i + 1) +
      s * s * (s - 1) * h * at(m, i + 1)
    );
  };
}

/** Forward, to port and up, for a hull with a heading, its bow down and its starboard side down. */
export function lying(heading: number, trim: number, list: number): Axes {
  const [h, a, b] = [heading * RAD, trim * RAD, list * RAD];
  const ahead: Vec = [Math.sin(h), Math.cos(h), 0];
  const port: Vec = [-Math.cos(h), Math.sin(h), 0];
  const up: Vec = [0, 0, 1];
  const forward = add(mul(ahead, Math.cos(a)), mul(up, -Math.sin(a)));
  const over = add(mul(up, Math.cos(a)), mul(ahead, Math.sin(a)));
  return [
    forward,
    add(mul(port, Math.cos(b)), mul(over, Math.sin(b))),
    add(mul(over, Math.cos(b)), mul(port, -Math.sin(b))),
  ];
}

/** A piece of the hull. Its own places are metres ahead of the bow, to port and above the water. */
export interface Piece {
  /** Where the bow at the waterline is, or would be. Metres east, north and up. */
  p: Vec;
  axes: Axes;
  trim: number;
  list: number;
  /** Which part of the ship it is, from the bow. */
  from: number;
  to: number;
}

type Curves = Record<'trim' | 'list' | 'sunk', (t: number) => number>;
const curves = (rows: Attitude[]): Curves => ({
  trim: gliding(rows, 'trim'),
  list: gliding(rows, 'list'),
  sunk: gliding(rows, 'sunk'),
});

/** Where the ship is and how it lies. The middle of everything is where it tilted, once it stood still. */
export class Motion {
  readonly file: SinkingFile;
  readonly heading: (t: number) => number;
  readonly speed: (t: number) => number;
  readonly #whole: Curves;
  readonly #bow: Curves | null;
  readonly #stern: Curves | null;
  /** East and north, for each second until it stood still. */
  readonly #way: [number, number][];

  constructor(file: SinkingFile) {
    this.file = file;
    this.heading = gliding(file.course, 'heading');
    this.speed = gliding(file.course, 'speed');
    this.#whole = curves(file.attitude);
    this.#bow = file.broken && curves(file.broken.bow);
    this.#stern = file.broken && curves(file.broken.stern);
    const stopped = file.course.find((c) => c.speed === 0)?.t ?? 0;
    const way: [number, number][] = [[0, 0]];
    for (let t = Math.floor(stopped); t > 0; t--) {
      const [e, n] = way[0] ?? [0, 0];
      const h = this.heading(t - 0.5) * RAD;
      const v = this.speed(t - 0.5);
      way.unshift([e - Math.sin(h) * v, n - Math.cos(h) * v]);
    }
    this.#way = way;
  }

  /** Where the line is around which the ship tilts. */
  place(t: number): Vec {
    const i = Math.max(0, Math.min(this.#way.length - 1, t));
    const [a, b] = [this.#way[Math.floor(i)], this.#way[Math.ceil(i)]] as [
      [number, number],
      [number, number],
    ];
    const s = i - Math.floor(i);
    return [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s, 0];
  }

  /** One hull, or the two that it broke into. */
  pieces(t: number): Piece[] {
    const { ship, broken } = this.file;
    if (!broken || t < broken.t || !this.#bow || !this.#stern)
      return [this.#piece(t, this.#whole, 0, ship.length)];
    return [
      this.#piece(t, this.#bow, 0, broken.at),
      this.#piece(t, this.#stern, broken.at, ship.length),
    ];
  }
  /** The piece that a place on board belongs to. */
  piece(t: number, fromBow: number): Piece {
    const pieces = this.pieces(t);
    return (pieces.find(({ to }) => fromBow <= to) ?? pieces.at(-1)) as Piece;
  }

  #piece(t: number, { trim, list, sunk }: Curves, from: number, to: number): Piece {
    const { pivot } = this.file.ship;
    const [a, b] = [trim(t), list(t)];
    const axes = lying(this.heading(t), a, b);
    const [e, n] = this.place(t);
    return { p: add([e, n, -sunk(t)], mul(axes[0], pivot)), axes, trim: a, list: b, from, to };
  }

  /** A place on board in the world: metres from the bow, to port, and above the water of old. */
  onBoard(piece: Piece, fromBow: number, port: number, above: number): Vec {
    return add(piece.p, outward(piece.axes, [-fromBow, port, above]));
  }
}
