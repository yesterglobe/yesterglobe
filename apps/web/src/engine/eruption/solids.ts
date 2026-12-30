import type { EruptionFile } from '@atlas/format';
import { type Corner, Mesh, Piece, ROOF, STONE } from '../fire/solids.ts';

type Point = [number, number];

/** What a face is made of. Stone and roofs are shared with London. */
export const SEATS = 3;
/** Never gives way. */
const NEVER = -1;
/** Metres. The walls of the town with their walk on top. */
const WALL = 8;
/** Square metres from which on a house has a court in its middle, and from which on a garden. */
const COURT = 170;
const GARDEN = 900;

/**
 * The houses of the town. Every one of them has walls and a roof that leans to both sides. The
 * larger ones are open in the middle, as Roman houses were, so that rain and light came in.
 */
export function houses({ lots }: Pick<EruptionFile, 'lots'>): Float32Array {
  const mesh = new Mesh();
  for (const [height = 0, minute = NEVER, ...flat] of lots) {
    const corners: Point[] = [];
    for (let i = 0; i + 1 < flat.length; i += 2)
      corners.push([(flat[i] ?? 0) / 10, (flat[i + 1] ?? 0) / 10]);
    const n = corners.length;
    const [cx, cy] = corners.reduce((s, p) => [s[0] + p[0] / n, s[1] + p[1] / n] as Point, [0, 0]);
    const luck = Math.abs((cx * 0.137 + cy * 0.0713) % 1);
    const size = areaOf(corners);
    const high = height / 10;
    const hour = minute < 0 ? NEVER : minute / 60;
    const inner = size > GARDEN ? 0.56 : 0.3 + 0.12 * luck;
    const open = size > COURT;
    const ring = (scale: number, z: number) =>
      corners.map(([x, y]): Corner => [cx + (x - cx) * scale, cy + (y - cy) * scale, z]);
    // A hand of air between neighbours, or their walls would flicker.
    const foot = ring(0.985, 0);
    const eaves = ring(0.985, high);
    const ridge = ring(open ? (1 + inner) / 2 : 0.42, high + (open ? 1.5 : 1.7));
    const face = (a: Corner[], b: Corner[], what: number, up: boolean, inwards = false) => {
      for (const [i, p] of a.entries()) {
        const j = (i + 1) % n;
        const [q, r, s] = [a[j], b[j], b[i]];
        if (!q || !r || !s) continue;
        const out: Corner = up
          ? [0, 0, 1]
          : [
              ((p[0] + q[0]) / 2 - cx) * (inwards ? -1 : 1),
              ((p[1] + q[1]) / 2 - cy) * (inwards ? -1 : 1),
              0,
            ];
        mesh.face(towards([p, q, r, s], out), what, hour, luck);
      }
    };
    face(foot, eaves, STONE, false);
    face(eaves, ridge, ROOF, true);
    if (!open) {
      mesh.face(towards(ridge, [0, 0, 1]), ROOF, hour, luck);
      continue;
    }
    const hole = ring(inner, high - 0.5);
    face(ridge, hole, ROOF, true);
    face(hole, ring(inner, 0), STONE, false, true);
  }
  return Float32Array.from(mesh.data);
}

/** What stood out: temples, theatres, and the walls of the town. All of them are simple models. */
export function monuments(
  { buildings }: Pick<EruptionFile, 'buildings'>,
  walls: readonly { outline: Point[]; top: number[] }[],
): Float32Array {
  const mesh = new Mesh();
  for (const { what, at, facing, length, width, minute } of buildings) {
    const angle = (facing * Math.PI) / 180;
    const along: Point = [Math.sin(angle), -Math.cos(angle)];
    const hour = minute < 0 ? NEVER : minute / 60;
    const piece = new Piece(mesh, at, along, hour, 0.4);
    const [l, w] = [length / 2, width / 2];
    if (what === 'temple') {
      const base = Math.min(3, width * 0.16);
      const top = base + width * 0.42;
      piece.box(-l, l, -w, w, 0, base);
      piece.box(-l + 0.6, l * 0.2, -w + 1, w - 1, base, top);
      const n = Math.max(4, Math.round(width / 3));
      for (let i = 0; i < n; i++) {
        const t = -w + 0.9 + ((width - 1.8) * i) / (n - 1);
        for (const s of i === 0 || i === n - 1 ? [l - 1, l * 0.6] : [l - 1])
          piece.box(s - 0.45, s + 0.45, t - 0.45, t + 0.45, base, top);
      }
      piece.roof(-l, l, -w, w, top, top + width * 0.2);
    } else if (what === 'hall') {
      piece.box(-l, l, -w, w, 0, 9, ROOF);
      piece.roof(-l, l, -w, w, 9, 9 + width * 0.2);
    } else if (what === 'court') {
      const deep = Math.min(4.5, width * 0.16);
      const outer: Point[] = [
        [-l, -w],
        [l, -w],
        [l, w],
        [-l, w],
      ];
      piece.ring(outer, 0, outer, 5, STONE);
      const [a, b] = [l - deep, w - deep];
      const within: Point[] = [
        [-a, -b],
        [a, -b],
        [a, b],
        [-a, b],
      ];
      piece.ring(outer, 5, within, 3.7, ROOF);
      for (const [i, [s, t]] of within.entries()) {
        const [p, q] = within[(i + 1) % 4] ?? [s, t];
        const n = Math.max(2, Math.round(Math.hypot(p - s, q - t) / 3.4));
        for (let k = 0; k < n; k++) {
          const [x, y] = [s + ((p - s) * k) / n, t + ((q - t) * k) / n];
          piece.box(x - 0.3, x + 0.3, y - 0.3, y + 0.3, 0, 3.7);
        }
      }
    } else {
      seats(piece, what === 'arena', l, w);
    }
  }
  for (const { outline, top } of walls) {
    const lift = ([x, y]: Point, z: number): Corner => [x, y, z];
    const [cx, cy] = [0, 1].map(
      (k) => outline.reduce((s, p) => s + (p[k] ?? 0), 0) / outline.length,
    );
    for (const [i, a] of outline.entries()) {
      const b = outline[(i + 1) % outline.length] ?? a;
      const face = [lift(a, 0), lift(b, 0), lift(b, WALL), lift(a, WALL)];
      mesh.face(towards(face, [a[0] - (cx ?? 0), a[1] - (cy ?? 0), 0]), STONE, NEVER, 0.8);
    }
    for (let i = 0; i + 2 < top.length; i += 3) {
      const corners = [0, 1, 2].map((k) => lift(outline[top[i + k] ?? 0] ?? [0, 0], WALL));
      mesh.face(towards(corners, [0, 0, 1]), STONE, NEVER, 0.9);
    }
  }
  return Float32Array.from(mesh.data);
}

/** Rows of seats around an arena, or half around a stage. */
function seats(piece: Piece, round: boolean, l: number, w: number): void {
  const ROWS = 7;
  const n = round ? 44 : 20;
  const [low, high] = round ? [0.4, 9.5] : [0.4, 11];
  const ring = (share: number): Point[] =>
    Array.from({ length: n + 1 }, (_, i): Point => {
      // The stage is in the front, and the seats lie behind it.
      const angle = round ? (i / n) * Math.PI * 2 : Math.PI / 2 + (i / n) * Math.PI;
      return round
        ? [Math.cos(angle) * l * share, Math.sin(angle) * w * share]
        : [l * 0.45 + Math.cos(angle) * l * 1.4 * share, Math.sin(angle) * w * share];
    });
  const from = round ? 0.46 : 0.34;
  for (let row = 0; row < ROWS; row++) {
    const [a, b] = [
      ring(from + ((1 - from) * row) / ROWS),
      ring(from + ((1 - from) * (row + 1)) / ROWS),
    ];
    const z = (k: number) => low + ((high - low) * k) / (ROWS - 1);
    piece.strip(a, row === 0 ? 0 : z(row - 1), a, z(row), SEATS);
    piece.strip(a, z(row), b, z(row), SEATS);
  }
  piece.strip(ring(1), 0, ring(1), high, STONE);
  if (!round) piece.box(l * 0.55, l, -w * 0.8, w * 0.8, 0, 8, ROOF);
}

/** The corners in the order in which their face looks to a side. */
function towards(corners: Corner[], [x, y, z]: Corner): Corner[] {
  const [a, b, c] = corners;
  if (!a || !b || !c) return corners;
  const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const side = (uy * vz - uz * vy) * x + (uz * vx - ux * vz) * y + (ux * vy - uy * vx) * z;
  return side < 0 ? [...corners].reverse() : corners;
}

function areaOf(shape: readonly Point[]): number {
  let sum = 0;
  for (const [i, b] of shape.entries()) {
    const a = shape[i - 1] ?? shape.at(-1) ?? b;
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(sum) / 2;
}
