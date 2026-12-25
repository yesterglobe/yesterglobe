import { type Heavens, hermite } from './sky.ts';
import { add, length, mul, sub, type Vector } from './vector.ts';

/** A place and a speed at one second, seen from the middle of the Earth. */
export interface State {
  t: number;
  r: Vector;
  v: Vector;
}

/** How strongly each body pulls: km³/s². */
const EARTH = 398_600.4418;
const MOON = 4902.8;
const SUN = 1.327_12e11;
/** The Earth is thicker at its equator, which bends every path close to it. */
const BULGE = 1.5 * 1.0826e-3 * EARTH * 6378.1 ** 2;

const pull = (way: Vector, strength: number) => mul(way, strength / length(way) ** 3);

/** What Earth, Moon and Sun do to something without an engine. */
export function gravity(heavens: Heavens, t: number, r: Vector): Vector {
  const moon = heavens.moon(t);
  const sun = heavens.sun(t);
  const far = length(r);
  const high = 5 * (r[2] / far) ** 2;
  const bulge = mul([r[0] * (high - 1), r[1] * (high - 1), r[2] * (high - 3)], BULGE / far ** 5);
  // The Earth falls towards Moon and Sun as well, and we travel with it.
  const tide = (body: Vector, strength: number) =>
    sub(pull(sub(body, r), strength), pull(body, strength));
  return add(add(pull(r, -EARTH), bulge), add(tide(moon, MOON), tide(sun, SUN)));
}

/** Falls freely until `end`, forwards or backwards in time, and keeps every step on the way. */
export function coast(heavens: Heavens, from: State, end: number): State[] {
  let { t, r, v } = from;
  const steps = [from];
  const direction = Math.sign(end - t);
  const at = (time: number, place: Vector) => gravity(heavens, time, place);
  while (Math.abs(end - t) > 1e-6) {
    const near = Math.min(
      Math.sqrt(length(r) ** 3 / EARTH),
      Math.sqrt(length(sub(r, heavens.moon(t))) ** 3 / MOON),
    );
    const h = Math.min(0.03 * near, Math.abs(end - t)) * direction;
    const a1 = at(t, r);
    const v2 = add(v, mul(a1, h / 2));
    const a2 = at(t + h / 2, add(r, mul(v, h / 2)));
    const v3 = add(v, mul(a2, h / 2));
    const a3 = at(t + h / 2, add(r, mul(v2, h / 2)));
    const v4 = add(v, mul(a3, h));
    const a4 = at(t + h, add(r, mul(v3, h)));
    r = add(r, mul(add(add(v, mul(v2, 2)), add(mul(v3, 2), v4)), h / 6));
    v = add(v, mul(add(add(a1, mul(a2, 2)), add(mul(a3, 2), a4)), h / 6));
    t += h;
    steps.push({ t, r, v });
  }
  return steps;
}

/** Looks up a moment between two steps. */
function between(steps: State[]): (t: number) => State {
  const line = (steps[0]?.t ?? 0) <= (steps.at(-1)?.t ?? 0) ? steps : steps.toReversed();
  let i = 0;
  return (t) => {
    while (i < line.length - 2 && t > (line[i + 1]?.t ?? t)) i++;
    while (i > 0 && t < (line[i]?.t ?? t)) i--;
    const [a, b] = [line[i] as State, line[i + 1] as State];
    const step = b.t - a.t;
    const s = (t - a.t) / step;
    return {
      t,
      r: hermite([...a.r, ...a.v], [...b.r, ...b.v], s, step),
      v: add(mul(a.v, 1 - s), mul(b.v, s)),
    };
  };
}

/**
 * The free fall from one known place to the next. Tables are rounded, and after two days a foot
 * per second is a hundred miles. So the fall is followed forwards from the first place and
 * backwards from the second, and in between the path goes over from the one to the other. `miss`
 * tells by how many kilometres the two differ.
 */
export function fall(
  heavens: Heavens,
  from: State & { known: boolean },
  to: State & { known: boolean },
): { at: (t: number) => State; miss: number } {
  const ahead = from.known ? coast(heavens, from, to.t) : null;
  const back = to.known ? coast(heavens, to, from.t) : null;
  const missed = [
    ...(ahead ? [length(sub(ahead.at(-1)?.r ?? to.r, to.r))] : []),
    ...(back ? [length(sub(back.at(-1)?.r ?? from.r, from.r))] : []),
  ];
  if (missed.length === 0) throw new Error('A free fall needs a speed at one of its ends');
  const [one, two] = [ahead && between(ahead), back && between(back)];
  const span = to.t - from.t;
  // Where only one speed is known, the other place moves the path towards itself.
  const moved = (path: (t: number) => State, end: State) => {
    const off = sub(end.r, path(end.t).r);
    return (t: number): State => {
      const { r, v } = path(t);
      return { t, r: add(r, off), v };
    };
  };
  const first = one ?? moved(two as (t: number) => State, from);
  const second = two ?? moved(one as (t: number) => State, to);
  const at = (t: number): State => {
    const x = Math.max(0, Math.min(1, (t - from.t) / span));
    const share = x * x * (3 - 2 * x);
    const [a, b] = [first(t), second(t)];
    return {
      t,
      r: add(mul(a.r, 1 - share), mul(b.r, share)),
      v: add(
        add(mul(a.v, 1 - share), mul(b.v, share)),
        mul(sub(b.r, a.r), (6 * x * (1 - x)) / span),
      ),
    };
  };
  return { at, miss: Math.min(...missed) };
}
