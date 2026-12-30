import type { FireFile, LonLat, SceneFile } from '@atlas/format';

type Point = [number, number];
export type Corner = [x: number, y: number, z: number];

/** What a face is made of decides its colour, and what the fire leaves of it. */
export const STONE = 0;
export const ROOF = 1;
export const TIMBER = 2;

/** Metres. */
const WALL = { high: 6.5, thick: 2.6 };
const DECK = 4.2;
/** Its piers stood close to each other: nineteen on 282 metres. */
const PIERS = 19;

/** Collects faces as triangles with everything a shader needs to know about them. */
export class Mesh {
  readonly data: number[] = [];

  face(corners: Corner[], material: number, hour: number, luck: number): void {
    const [a, b, c] = corners;
    if (!a || !b || !c) return;
    const u = b.map((v, i) => v - (a[i] ?? 0)) as Corner;
    const v = c.map((w, i) => w - (a[i] ?? 0)) as Corner;
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const size = Math.hypot(...n) || 1;
    const normal = n.map((x) => x / size);
    for (let i = 2; i < corners.length; i++)
      for (const corner of [a, corners[i - 1] ?? a, corners[i] ?? a])
        this.data.push(...corner, ...normal, material, hour, luck);
  }
}

/** A piece of a building in its own directions: along it, across it and up. */
export class Piece {
  readonly #mesh: Mesh;
  readonly #at: Point;
  readonly #along: Point;
  readonly #hour: number;
  readonly #luck: number;

  constructor(mesh: Mesh, at: Point, along: Point, hour: number, luck: number) {
    this.#mesh = mesh;
    this.#at = at;
    this.#along = along;
    this.#hour = hour;
    this.#luck = luck;
  }

  #place(s: number, t: number, z: number): Corner {
    const [ux, uy] = this.#along;
    return [this.#at[0] + ux * s - uy * t, this.#at[1] + uy * s + ux * t, z];
  }
  #face(corners: Corner[], material: number): void {
    const placed = corners.map(([s, t, z]) => this.#place(s, t, z));
    this.#mesh.face(placed, material, this.#hour, this.#luck);
  }

  /** From `s0` to `s1` along and `t0` to `t1` across. */
  box(s0: number, s1: number, t0: number, t1: number, z0: number, z1: number, top = STONE): void {
    const ring: Point[] = [
      [s0, t0],
      [s1, t0],
      [s1, t1],
      [s0, t1],
    ];
    for (const [i, [s, t]] of ring.entries()) {
      const [p, q] = ring[(i + 1) % 4] ?? [s, t];
      this.#face(
        [
          [s, t, z0],
          [p, q, z0],
          [p, q, z1],
          [s, t, z1],
        ],
        STONE,
      );
    }
    this.#face(
      ring.map(([s, t]) => [s, t, z1]),
      top,
    );
  }

  /** A roof with its ridge along the piece, and the gables that close it. */
  roof(s0: number, s1: number, t0: number, t1: number, z: number, ridge: number): void {
    const t = (t0 + t1) / 2;
    this.#face(
      [
        [s0, t0, z],
        [s1, t0, z],
        [s1, t, ridge],
        [s0, t, ridge],
      ],
      ROOF,
    );
    this.#face(
      [
        [s1, t1, z],
        [s0, t1, z],
        [s0, t, ridge],
        [s1, t, ridge],
      ],
      ROOF,
    );
    this.#face(
      [
        [s0, t1, z],
        [s0, t0, z],
        [s0, t, ridge],
      ],
      STONE,
    );
    this.#face(
      [
        [s1, t0, z],
        [s1, t1, z],
        [s1, t, ridge],
      ],
      STONE,
    );
  }

  /** Faces from one line to another above or beside it. */
  strip(a: readonly Point[], z0: number, b: readonly Point[], z1: number, material: number): void {
    for (const [i, [s, t]] of a.entries()) {
      const [next, over, side] = [a[i + 1], b[i], b[i + 1]];
      if (!next || !over || !side) continue;
      this.#face(
        [
          [s, t, z0],
          [...next, z0],
          [...side, z1],
          [...over, z1],
        ],
        material,
      );
    }
  }
  /** The same all around. */
  ring(a: readonly Point[], z0: number, b: readonly Point[], z1: number, material: number): void {
    const closed = (line: readonly Point[]) => [...line, ...line.slice(0, 1)];
    this.strip(closed(a), z0, closed(b), z1, material);
  }

  tower(s: number, t: number, side: number, z: number): void {
    const half = side / 2;
    this.box(s - half, s + half, t - half, t + half, 0, z);
    // Four little points on top, by which one recognises a church tower from far away.
    for (const [a, b] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as const)
      this.box(
        s + a * half * 0.8 - half * 0.2,
        s + a * half * 0.8 + half * 0.2,
        t + b * half * 0.8 - half * 0.2,
        t + b * half * 0.8 + half * 0.2,
        z,
        z + side * 0.32,
      );
  }
}

/**
 * Everything that is not a house. Where the buildings stood and which way they looked comes from
 * the map of 1666. How they looked is a model: every church has a nave and a tower in the west.
 */
export function solids(
  fire: FireFile,
  ground: SceneFile['ground']['features'],
  local: (at: LonLat) => Point,
): Float32Array {
  const mesh = new Mesh();
  for (const { what, at, facing, length, width, minute } of fire.buildings) {
    const angle = (facing * Math.PI) / 180;
    const luck = Math.abs((at[0] * 0.137 + at[1] * 0.071) % 1);
    const hour = minute === null ? -1 : minute / 60;
    const piece = new Piece(mesh, at, [Math.sin(angle), -Math.cos(angle)], hour, luck);
    const [l, w] = [length / 2, width / 2];
    if (what === 'church') {
      const high = 8 + luck * 2.5;
      piece.box(-l + 6, l, -w, w, 0, high, ROOF);
      piece.roof(-l + 6, l, -w, w, high, high + w * 0.85);
      piece.tower(-l + 3.4, 0, 6.8, 21 + luck * 9);
    } else if (what === 'cathedral') {
      // The crossing on the map of 1666 lies a little to the east of its middle.
      const [cross, half, arm] = [l * 0.07, 14.5, 41];
      piece.box(-l, l, -w, w, 0, 21, ROOF);
      piece.roof(-l, l, -w * 0.62, w * 0.62, 27, 36);
      piece.box(-l, l, -w * 0.62, w * 0.62, 21, 27, ROOF);
      const across = new Piece(mesh, at, [Math.cos(angle), Math.sin(angle)], hour, luck);
      // Turned by a quarter, what was along is now across.
      across.box(-arm, arm, -cross - half, -cross + half, 0, 27, ROOF);
      across.roof(-arm, arm, -cross - half, -cross + half, 27, 36);
      piece.tower(cross, 0, 17, 62);
    } else if (what === 'castle') {
      piece.box(-l, l, -w, w, 0, 27, ROOF);
      for (const [a, b] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ] as const)
        piece.tower(a * (l - 1), b * (w - 1), 7, 33);
    } else {
      piece.box(-l, l, -w, w, 0, 11, ROOF);
      piece.roof(-l, l, -w, w, 11, 11 + w * 0.8);
    }
  }
  for (const { properties, geometry } of ground) {
    const { what, width = 0 } = properties;
    if ((what !== 'city-wall' && what !== 'bridge') || geometry.type !== 'MultiLineString')
      continue;
    for (const line of geometry.coordinates) {
      const points = line.map(local);
      for (const [i, b] of points.entries()) {
        const a = points[i - 1];
        if (!a) continue;
        const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const along: Point = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
        const piece = new Piece(mesh, a, along, -1, 0.5);
        if (what === 'city-wall') {
          piece.box(0, length, -WALL.thick / 2, WALL.thick / 2, 0, WALL.high);
          continue;
        }
        piece.box(0, length, -width / 2, width / 2, DECK - 1.2, DECK);
        for (let k = 0; k < PIERS; k++) {
          const s = (length * (k + 0.5)) / PIERS;
          piece.box(s - 2.8, s + 2.8, -width * 1.5, width * 1.5, 0, 1.6);
          piece.box(s - 2, s + 2, -width / 2, width / 2, 1.6, DECK - 1.2);
        }
      }
    }
  }
  return Float32Array.from(mesh.data);
}
