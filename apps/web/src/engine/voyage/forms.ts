import type { Form } from '@atlas/format';
import { Mesh, type Paint } from '../mesh.ts';

/**
 * Simple models with the true height and width. The lander is 7.04 metres tall and 9.45 metres
 * wide from foot to foot (Apollo 11 Lunar Surface Journal), the rocket 110.6 metres tall and
 * 10.1 metres thick (NASA). What lies in between is drawn after photographs.
 */
const WHITE: Paint = [0.86, 0.86, 0.84];
const BLACK: Paint = [0.07, 0.07, 0.08];
const SILVER: Paint = [0.62, 0.64, 0.67];
const GREY: Paint = [0.5, 0.5, 0.5];
const GOLD: Paint = [0.72, 0.5, 0.2];
const AMBER: Paint = [0.5, 0.31, 0.13];
const DARK: Paint = [0.16, 0.15, 0.15];
const RED: Paint = [0.66, 0.13, 0.14];
const BLUE: Paint = [0.12, 0.17, 0.4];

/** From the ground to the deck of the lower part, and to the top of the lander. */
export const DECK = 3.23;
export const TOP = 7.04;
/** From the joint of capsule and engine part to the tip and to the end of the nozzle. */
export const NOSE = 3.48;
const NOZZLE = -7.5;

function paint(mesh: Mesh, color: Paint, shine = 0.15): Mesh {
  mesh.paint = color;
  mesh.shine = shine;
  return mesh;
}

function lower(m: Mesh): Mesh {
  const eighth = Math.PI / 8;
  paint(m, GOLD, 0.6).tube([0, 0, 1.55], [0, 0, 2.95], 2.2, 2.2, 8, true, eighth);
  paint(m, DARK, 0.2).tube([0, 0, 2.95], [0, 0, DECK], 2.2, 2.05, 8, true, eighth);
  paint(m, AMBER, 0.5);
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    m.box([c * 1.62 - 0.5, s * 1.62 - 0.5, 1.7], [c * 1.62 + 0.5, s * 1.62 + 0.5, 2.8]);
  }
  paint(m, GREY, 0.4).tube([0, 0, 1.55], [0, 0, 0.45], 0.3, 0.75, 16, false);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const at = (r: number, side: number, z: number) =>
      [Math.cos(a) * r - Math.sin(a) * side, Math.sin(a) * r + Math.cos(a) * side, z] as const;
    paint(m, GOLD, 0.6).tube(at(2.1, 0, 2.95), at(4.18, 0, 0.12), 0.11, 0.08, 8);
    paint(m, AMBER, 0.5);
    for (const side of [-1, 1]) {
      m.tube(at(2.0, side * 0.85, 1.65), at(3.62, 0, 0.88), 0.055, 0.055, 6);
      m.tube(at(2.0, side * 0.85, 2.85), at(2.75, 0, 2.06), 0.05, 0.05, 6);
    }
    paint(m, GOLD, 0.5).tube(at(4.255, 0, 0.0), at(4.255, 0, 0.17), 0.3, 0.47, 14);
  }
  // The way down for the crew: a small balcony and nine rungs along the front leg.
  paint(m, WHITE, 0.3).box([1.9, -0.42, 2.98], [2.95, 0.42, 3.04]);
  for (const y of [-0.24, 0.24]) m.tube([2.62, y, 2.72], [3.86, y, 0.92], 0.025, 0.025, 6);
  for (let i = 0; i < 9; i++) {
    const [x, z] = [2.62 + (i / 8) * 1.24, 2.72 - (i / 8) * 1.8];
    m.box([x - 0.02, -0.24, z - 0.02], [x + 0.02, 0.24, z + 0.02]);
  }
  return m;
}

function upper(m: Mesh): Mesh {
  // The cabin lies on its side, with two windows that look down in front.
  paint(m, SILVER, 0.35).tube([0.2, 0, 4.45], [1.55, 0, 4.45], 1.17, 1.17, 16);
  paint(m, DARK, 0.3).tube([1.55, 0, 4.45], [2.05, 0, 4.3], 1.17, 0.72, 10);
  paint(m, SILVER, 0.35).box([-1.0, -1.15, DECK], [0.6, 1.15, 5.7]);
  paint(m, DARK, 0.25).box([-1.95, -0.95, 3.45], [-1.0, 0.95, 5.2]);
  paint(m, SILVER, 0.35).ball([-0.15, 1.5, 4.1], 0.72, 12).ball([-0.15, -1.5, 4.1], 0.72, 12);
  paint(m, GOLD, 0.5).box([-0.75, -1.95, 3.5], [0.45, -1.1, 4.0]);
  paint(m, SILVER, 0.35).box([-0.75, 1.1, 4.5], [0.4, 1.9, 5.3]);
  paint(m, BLACK, 0.9);
  for (const y of [-1, 1])
    m.triangle([1.98, y * 0.28, 4.62], [1.72, y * 0.92, 4.98], [1.72, y * 0.24, 5.1]).triangle(
      [1.72, y * 0.24, 5.1],
      [1.72, y * 0.92, 4.98],
      [1.98, y * 0.28, 4.62],
    );
  paint(m, WHITE, 0.2).box([1.9, -0.4, 3.35], [2.02, 0.4, 4.15]);
  paint(m, SILVER, 0.5).tube([0, 0, 5.7], [0, 0, 6.25], 0.46, 0.42, 16);
  // Small engines on four arms hold its attitude.
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    const [x, y] = [Math.cos(a) * 2.25 - 0.1, Math.sin(a) * 2.25];
    paint(m, SILVER, 0.4).tube([x * 0.6, y * 0.6, 4.55], [x, y, 4.6], 0.05, 0.05, 6);
    m.box([x - 0.13, y - 0.13, 4.42], [x + 0.13, y + 0.13, 4.78]);
    paint(m, GREY, 0.4)
      .tube([x, y, 4.78], [x, y, 4.98], 0.03, 0.08, 8)
      .tube([x, y, 4.42], [x, y, 4.22], 0.03, 0.08, 8);
  }
  // The radar that finds the other ship is the highest point.
  paint(m, GREY, 0.3).tube([1.2, 0, 5.5], [1.45, 0, 6.5], 0.05, 0.05, 6);
  paint(m, WHITE, 0.3).tube([1.4, 0, 6.7], [1.62, 0, 6.74], 0.12, 0.34, 14);
  paint(m, WHITE, 0.3).tube([-0.9, 1.0, 5.6], [-0.9, 1.35, 6.45], 0.03, 0.03, 6);
  paint(m, WHITE, 0.3).tube([-0.95, 1.35, 6.4], [-0.72, 1.42, 6.62], 0.08, 0.33, 14);
  return m;
}

function capsule(m: Mesh, z = 0): Mesh {
  paint(m, SILVER, 0.9).tube([0, 0, z], [0, 0, z + 0.25], 1.9, 1.955, 32);
  m.tube([0, 0, z + 0.25], [0, 0, z + 2.75], 1.955, 0.5, 32);
  paint(m, GREY, 0.5).tube([0, 0, z + 2.75], [0, 0, z + NOSE], 0.42, 0.36, 16);
  paint(m, BLACK, 0.9);
  for (const a of [-0.45, 0.45]) {
    const at = (h: number, side: number) => {
      const r = 1.955 - ((h - 0.25) / 2.5) * 1.455 + 0.02;
      return [Math.cos(a + side / r) * r, Math.sin(a + side / r) * r, z + h] as const;
    };
    m.plate(at(1.3, -0.16), at(1.3, 0.16), at(1.65, 0.14), at(1.65, -0.14));
  }
  return m;
}

function service(m: Mesh, z = 0): Mesh {
  paint(m, SILVER, 0.5).tube([0, 0, z - 4.6], [0, 0, z], 1.955, 1.955, 32);
  paint(m, WHITE, 0.2);
  for (const a of [0.3, 3.44]) {
    const at = (h: number, side: number) =>
      [Math.cos(a + side) * 1.975, Math.sin(a + side) * 1.975, z + h] as const;
    m.quad(at(-4.1, -0.45), at(-4.1, 0.45), at(-1.9, 0.45), at(-1.9, -0.45));
  }
  paint(m, GREY, 0.4).tube([0, 0, z - 4.6], [0, 0, z + NOZZLE], 0.35, 1.2, 24, false);
  m.tube([0, 0, z + NOZZLE], [0, 0, z - 4.6], 1.18, 0.33, 24, false);
  for (let i = 0; i < 4; i++) {
    const a = 0.1 + (i * Math.PI) / 2;
    const [x, y] = [Math.cos(a) * 2.05, Math.sin(a) * 2.05];
    paint(m, SILVER, 0.4).box([x - 0.12, y - 0.12, z - 1.35], [x + 0.12, y + 0.12, z - 0.85]);
  }
  paint(m, WHITE, 0.3).tube([0, 1.9, z - 4.4], [0, 3.1, z - 5.0], 0.05, 0.05, 6);
  for (const [x, h] of [
    [-0.42, 0.42],
    [0.42, 0.42],
    [-0.42, -0.42],
    [0.42, -0.42],
  ] as const)
    m.tube([x, 3.1, z - 5 + h], [x, 3.35, z - 5 + h], 0.1, 0.4, 14);
  return m;
}

/** The rocket stands on its end, and what has fallen away is missing from below. */
function rocket(from: 1 | 2 | 3): Mesh {
  const m = new Mesh();
  const [first, second, third] = [42.1, 24.9, 18.8];
  if (from === 1) {
    paint(m, WHITE, 0.2).tube([0, 0, 0], [0, 0, first], 5.03, 5.03, 36);
    paint(m, BLACK, 0.2);
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      panel(m, a, 5.05, 0.5, 9, 0.39);
      panel(m, a + Math.PI / 4, 5.05, 30, first, 0.39);
      // Fins and the housings of the outer engines.
      const [c, s] = [Math.cos(a + Math.PI / 4), Math.sin(a + Math.PI / 4)];
      paint(m, WHITE, 0.2).tube([c * 4.7, s * 4.7, -2.4], [c * 4.7, s * 4.7, 6.5], 1.9, 0.4, 16);
      m.plate(
        [c * 5, s * 5, 4.5],
        [c * 9.3, s * 9.3, 0.6],
        [c * 9.3, s * 9.3, -1.8],
        [c * 5, s * 5, -1.8],
      );
      paint(m, GREY, 0.4).tube(
        [c * 4.6, s * 4.6, -2],
        [c * 4.6, s * 4.6, -5.6],
        0.7,
        1.85,
        18,
        false,
      );
      paint(m, BLACK, 0.2);
    }
    paint(m, GREY, 0.4).tube([0, 0, 0], [0, 0, -5.6], 0.7, 1.85, 18, false);
  }
  let z = from === 1 ? first : 0;
  if (from <= 2) {
    paint(m, BLACK, 0.2).tube([0, 0, z], [0, 0, z + 5.2], 5.03, 5.03, 36);
    paint(m, WHITE, 0.2).tube([0, 0, z + 5.2], [0, 0, z + second], 5.03, 5.03, 36);
    if (from === 2) paint(m, GREY, 0.4).tube([0, 0, 0], [0, 0, -3], 0.8, 2, 18, false);
    z += second;
  }
  paint(m, WHITE, 0.2);
  if (from <= 2) m.tube([0, 0, z], [0, 0, z + 5.7], 5.03, 3.3, 36);
  else paint(m, GREY, 0.4).tube([0, 0, z + 2], [0, 0, z - 1.5], 0.5, 1, 18, false);
  paint(m, WHITE, 0.2).tube([0, 0, z + (from <= 2 ? 5.7 : 0)], [0, 0, z + third], 3.3, 3.3, 36);
  paint(m, BLACK, 0.2).tube([0, 0, z + third - 0.9], [0, 0, z + third], 3.32, 3.32, 36);
  z += third;
  // Behind these panels sits the lander.
  paint(m, WHITE, 0.2).tube([0, 0, z], [0, 0, z + 8.5], 3.3, 1.96, 36);
  z += 8.5 + 4.6;
  service(m, z);
  capsule(m, z);
  if (from === 1) {
    paint(m, WHITE, 0.2).tube([0, 0, z + NOSE + 1.6], [0, 0, z + NOSE + 7.2], 0.33, 0.33, 12);
    m.tube([0, 0, z + NOSE + 7.2], [0, 0, z + NOSE + 8.4], 0.33, 0.02, 12);
    for (const [x, y] of [
      [1, 1],
      [-1, 1],
      [1, -1],
      [-1, -1],
    ] as const)
      m.tube([x * 0.45, y * 0.45, z + 2.8], [x * 0.16, y * 0.16, z + NOSE + 1.7], 0.05, 0.05, 6);
  }
  return m;
}

/** Three parachutes, each 25 metres wide, on lines above the capsule. */
function chutes(m: Mesh): Mesh {
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * 2 * Math.PI;
    const [x, y] = [Math.cos(a) * 12.5, Math.sin(a) * 12.5];
    const lean = (r: number, k: number, z: number) => {
      const turn = (k / 24) * 2 * Math.PI;
      return [x + Math.cos(turn) * r, y + Math.sin(turn) * r, z] as const;
    };
    const rings = [
      [10.6, 46],
      [10.2, 49],
      [7.6, 52.2],
      [1.2, 53.6],
    ] as const;
    for (let k = 0; k < 24; k++) {
      paint(m, k % 4 < 2 ? [0.88, 0.36, 0.14] : WHITE, 0);
      for (let n = 1; n < rings.length; n++) {
        const [[r0, z0], [r1, z1]] = [rings[n - 1], rings[n]] as [
          [number, number],
          [number, number],
        ];
        m.plate(lean(r0, k, z0), lean(r0, k + 1, z0), lean(r1, k + 1, z1), lean(r1, k, z1));
      }
      if (k % 3 === 0) paint(m, GREY, 0).tube([0, 0, NOSE], lean(10.6, k, 46), 0.03, 0.03, 3);
    }
  }
  return m;
}

function panel(m: Mesh, a: number, r: number, z0: number, z1: number, wide: number): void {
  const parts = 5;
  for (let i = 0; i < parts; i++) {
    const at = (k: number, z: number) => {
      const angle = a - wide + (2 * wide * k) / parts;
      return [Math.cos(angle) * r, Math.sin(angle) * r, z] as const;
    };
    m.quad(at(i, z0), at(i + 1, z0), at(i + 1, z1), at(i, z1));
  }
}

function person(): Mesh {
  const m = new Mesh();
  const suit: Paint = [0.88, 0.87, 0.84];
  const swing = (limb: number, build: () => void) => {
    m.limb = limb;
    build();
    m.limb = 0;
  };
  for (const side of [-1, 1])
    swing(side, () => {
      paint(m, suit, 0.1).tube([0, side * 0.13, 0.12], [0, side * 0.12, 0.92], 0.1, 0.13, 8);
      paint(m, GREY, 0.1).box([-0.12, side * 0.13 - 0.08, 0], [0.2, side * 0.13 + 0.08, 0.13]);
    });
  paint(m, suit, 0.1).tube([0, 0, 0.86], [0, 0, 1.45], 0.22, 0.25, 10);
  // The arms swing against the legs.
  for (const side of [-1, 1])
    swing(-side * 2, () => {
      paint(m, suit, 0.1)
        .tube([0, side * 0.28, 1.42], [0.12, side * 0.36, 1.14], 0.09, 0.08, 8)
        .tube([0.12, side * 0.36, 1.14], [0.34, side * 0.3, 1.04], 0.08, 0.07, 8);
      paint(m, GREY, 0.1).ball([0.38, side * 0.29, 1.03], 0.075, 6);
    });
  paint(m, WHITE, 0.15).box([-0.44, -0.24, 0.88], [-0.2, 0.24, 1.55]);
  m.box([-0.42, -0.23, 1.55], [-0.22, 0.23, 1.72]);
  paint(m, suit, 0.15).ball([0, 0, 1.62], 0.19, 12);
  paint(m, GOLD, 1).ball([0.055, 0, 1.63], 0.165, 12);
  return m;
}

function flag(): Mesh {
  const m = paint(new Mesh(), SILVER, 0.6);
  // Stripes lie in the plane of x and z; the upper edge hangs on a rod.
  m.tube([0, 0, 0], [0, 0, 2.15], 0.014, 0.014, 6).tube(
    [0, 0, 2.13],
    [1.5, 0, 2.13],
    0.01,
    0.01,
    6,
  );
  const [wide, high] = [1.5, 0.9];
  for (let i = 0; i < 13; i++) {
    const [z1, z0] = [2.12 - (i / 13) * high, 2.12 - ((i + 1) / 13) * high];
    const x0 = i < 7 ? wide * 0.4 : 0;
    paint(m, i % 2 ? [0.9, 0.9, 0.9] : RED, 0.05);
    m.plate([x0, 0, z0], [wide, 0, z0], [wide, 0, z1], [x0, 0, z1]);
  }
  paint(m, BLUE, 0.05);
  const z = 2.12 - (7 / 13) * high;
  m.plate([0, 0, z], [wide * 0.4, 0, z], [wide * 0.4, 0, 2.12], [0, 0, 2.12]);
  return m;
}

function camera(): Mesh {
  const m = paint(new Mesh(), SILVER, 0.5);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * 2 * Math.PI;
    m.tube([Math.cos(a) * 0.45, Math.sin(a) * 0.45, 0], [0, 0, 1.35], 0.015, 0.015, 6);
  }
  paint(m, WHITE, 0.3).box([-0.14, -0.08, 1.35], [0.14, 0.08, 1.45]);
  paint(m, BLACK, 0.5).tube([0.14, 0, 1.4], [0.21, 0, 1.4], 0.035, 0.035, 10);
  return m;
}

function instrument(): Mesh {
  const m = paint(new Mesh(), GOLD, 0.6);
  m.box([-0.3, -0.3, 0.12], [0.3, 0.3, 0.3]);
  paint(m, SILVER, 0.4).tube([0, 0, 0.3], [0, 0, 0.5], 0.14, 0.12, 14);
  // Its two wings catch the light of the Sun.
  for (const side of [-1, 1])
    paint(m, BLUE, 0.9).plate(
      [-0.45, side * 0.45, 0.2],
      [0.45, side * 0.45, 0.2],
      [0.45, side * 1.15, 0.75],
      [-0.45, side * 1.15, 0.75],
    );
  return m;
}

function reflector(): Mesh {
  const m = paint(new Mesh(), SILVER, 0.5);
  m.box([-0.3, -0.28, 0], [0.3, 0.28, 0.05]);
  paint(m, [0.55, 0.62, 0.72], 1);
  m.plate([-0.23, -0.23, 0.08], [0.2, -0.23, 0.32], [0.2, 0.23, 0.32], [-0.23, 0.23, 0.08]);
  return m;
}

function sheet(): Mesh {
  const m = paint(new Mesh(), SILVER, 0.5).tube([0, 0, 0], [0, 0, 1.55], 0.015, 0.015, 6);
  paint(m, [0.85, 0.87, 0.9], 1);
  m.plate([0, -0.15, 0.13], [0, 0.15, 0.13], [0, 0.15, 1.53], [0, -0.15, 1.53]);
  return m;
}

export type Shape =
  Form | 'person' | 'flag' | 'camera' | 'instrument' | 'reflector' | 'sheet' | 'stage';

export const BUILD: Record<Shape, () => Mesh> = {
  rocket: () => rocket(1),
  'rocket-second': () => rocket(2),
  'rocket-third': () => rocket(3),
  ship: () => service(capsule(new Mesh())),
  capsule: () => capsule(new Mesh()),
  'capsule-chutes': () => chutes(capsule(new Mesh())),
  lander: () => upper(lower(new Mesh())),
  'lander-top': () => upper(new Mesh()),
  stage: () => lower(new Mesh()),
  person,
  flag,
  camera,
  instrument,
  reflector,
  sheet,
};
