import type { P3 } from '../mesh.ts';
import { DECK, half, LENGTH, sheer } from './lines.ts';
import { chance, STUFF, Yard } from './olympic.ts';

const WHITE: P3 = [0.62, 0.61, 0.57];
const PLANKS: P3 = [0.26, 0.17, 0.095];

/** A lifeboat, 30 feet long. Cutters and collapsible boats are the same, only smaller or lower. */
export function lifeboat(): number[] {
  const yard = new Yard();
  const [long, wide, deep] = [4.57, 1.38, 1.2];
  const shape = (u: number, v: number, inset: number): P3 => {
    const end = Math.abs(2 * u - 1);
    const y =
      (wide - inset) *
      (1 - end ** 2.6) ** 0.8 *
      Math.sin(Math.min(1, v * 0.72 + 0.28) * (Math.PI / 2)) ** 1.5;
    const keel = -deep * 0.5 + end ** 3 * 0.35;
    const rim = deep * 0.5 + end ** 2 * 0.42;
    return [
      (2 * u - 1) * (long - inset * 0.5),
      v === 0 ? 0 : y,
      keel + (rim - keel) * v + inset * 0.6,
    ];
  };
  const net = (inset: number, sign: number) =>
    Array.from({ length: 17 }, (_, i) =>
      Array.from({ length: 6 }, (_, k): P3 => {
        const [x, y, z] = shape(i / 16, k / 5, inset);
        return [x, y * sign, z];
      }),
    );
  for (const sign of [1, -1]) {
    yard.with(WHITE, STUFF.plain, 0.62).sheet(net(0, sign), ([x, , z]) => [x, 0, z + 0.2]);
    yard.with(PLANKS, STUFF.plain, 0.5).sheet(net(0.08, sign), ([x, y, z]) => [x, y * 2, z - 0.2]);
  }
  yard.with(PLANKS, STUFF.plain, 0.1);
  for (const x of [-2.9, -1.75, -0.6, 0.6, 1.75, 2.9]) {
    const y = wide * (1 - (Math.abs(x) / long) ** 2.6) ** 0.8 - 0.12;
    yard.box([x - 0.13, -y, 0.12], [x + 0.13, y, 0.17]);
  }
  return yard.data;
}

/** Four pairs of oars on the water, for boats that are being rowed. */
export function oars(): number[] {
  const yard = new Yard().with([0.4, 0.3, 0.18], STUFF.plain, 0.05);
  for (const x of [-2.2, -0.9, 0.4, 1.7])
    for (const sign of [1, -1])
      yard.tube([x, sign * 1.1, 0.55], [x - 0.5, sign * 4.1, -0.28], 0.035, 0.05, 5, true);
  return yard.data;
}

/** An iceberg one metre high and three metres long, to be stretched. */
export function iceberg(seed: number): number[] {
  const yard = new Yard().with([0.74, 0.79, 0.83], STUFF.ice, 0);
  const rough = (a: number, h: number) => {
    let sum = 0;
    for (let i = 1; i < 6; i++)
      sum += Math.sin(a * i * 1.7 + chance(seed + i) * 9 + h * i * 2.1) / (i + 1.2);
    return sum;
  };
  const [around, up] = [44, 13];
  const at = (i: number, k: number): P3 => {
    const a = ((i % around) / around) * Math.PI * 2;
    const h = k / up;
    // Broken faces instead of round ones.
    const chip =
      1 + 0.16 * (chance(Math.floor((i % around) / 3) * 17 + Math.floor(k / 2) * 5 + seed) - 0.5);
    // A steep shoulder on one side and a long back on the other.
    const lean = 0.42 * h * Math.cos(chance(seed) * 6);
    const r = (1 - h ** 1.7) ** 0.62 * (1 + 0.24 * rough(a, h * 2)) * (k === 0 ? 1.04 : chip);
    const high = h * (0.78 + 0.3 * Math.max(0, rough(a * 0.5 + 1, h)));
    return [Math.cos(a) * r * 1.5 + lean, Math.sin(a) * r * 0.95, k === up ? 0.98 : high];
  };
  for (let k = 0; k < up; k++)
    for (let i = 0; i < around; i++) {
      yard.triangle(at(i, k), at(i + 1, k), at(i + 1, k + 1));
      yard.triangle(at(i, k), at(i + 1, k + 1), at(i, k + 1));
    }
  return yard.data;
}

/** The Carpathia: one tall funnel and four masts. Drawn after photographs, 170 by 19.6 metres. */
export function carpathia(length: number, breadth: number): number[] {
  const yard = new Yard();
  const [along, across] = [LENGTH / length, breadth / (2 * half(LENGTH / 2, 5))];
  const top = 9.2;
  const wide = (x: number, z: number) => half(x * along, z * (DECK.c / top)) * across;
  const net = (sign: number) =>
    Array.from({ length: 61 }, (_, i) => {
      const x = (i / 60) ** 1.05 * length;
      return Array.from({ length: 9 }, (_, k): P3 => {
        const low = x / length > 0.955 ? ((x / length - 0.955) / 0.045) * 4 : -5;
        const z = low + ((top - low) * k) / 8;
        return [-x, sign * wide(x, z), z + sheer(x * along) * 0.7];
      });
    });
  yard.with([0.014, 0.014, 0.016], STUFF.hull, 0.03);
  yard.sheet(net(1), ([x, , z]) => [x, 0, z]).sheet(net(-1), ([x, , z]) => [x, 0, z]);
  yard.with(PLANKS, STUFF.deck, 0.1);
  for (let i = 0; i < 40; i++) {
    const [a, b] = [(i / 40) * length, ((i + 1) / 40) * length];
    const z = (x: number) => top - 0.8 + sheer(x * along) * 0.7;
    yard.quad(
      [-a, -wide(a, top), z(a)],
      [-a, wide(a, top), z(a)],
      [-b, wide(b, top), z(b)],
      [-b, -wide(b, top), z(b)],
    );
  }
  yard.with(WHITE, STUFF.windows, 0.3);
  yard.house([44, 118], [-8.6, 8.6], [top - 0.4, top + 2.4]);
  yard.house([48, 112], [-7.6, 7.6], [top + 2.4, top + 4.9]);
  yard.house([49, 60], [-5, 5], [top + 4.9, top + 7.5]);
  yard.house([128, 146], [-6, 6], [top - 0.4, top + 2]);
  yard.with(WHITE, STUFF.plain, 0.2);
  yard.house([46, 116], [-8.8, 8.8], [top + 4.9, top + 5.1]);
  for (const x of [66, 77, 88, 99]) yard.pair([x, x + 8], [6.6, 8.6], [top + 5.4, top + 6.6]);
  yard.with([0.42, 0.07, 0.035], STUFF.plain, 0.22).pipe(72, [top + 5, 33], 2.6, 2.3, 0.05);
  yard.with([0.012, 0.012, 0.014], STUFF.plain, 0.02).pipe(72.9, [33, 37.5], 2.6, 2.3, 0.05);
  yard.with([0.5, 0.33, 0.16], STUFF.plain, 0.05);
  for (const x of [27, 55, 104, 134])
    yard.tube([-x, 0, top], [-x - 2.4, 0, 45], 0.32, 0.1, 8, true);
  yard.with([1, 0.86, 0.6], STUFF.lamp, 0).ball([-28.6, 0, 30], 0.3, 6);
  return yard.data;
}
