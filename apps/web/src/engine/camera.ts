import {
  type Axes,
  add,
  beside,
  cross,
  dot,
  len,
  mixed,
  mul,
  sub,
  unit,
  type Vec,
} from './vector.ts';

/** Tangent of half the angle from the bottom to the top of the picture, as on the map. */
export const TAN = Math.tan((36.87 / 2) * (Math.PI / 180));

/** From where and in which direction one looks. `home` says what places are measured from. */
export interface Pose<H = string> {
  home: H;
  /** What stands in the middle of the picture. */
  target: Vec;
  /** From the target towards the eye. */
  back: Vec;
  up: Vec;
  /** From the target to the eye. */
  far: number;
}

/** The room for the picture: its shape, and how much of it no text covers. */
export interface Room {
  aspect: number;
  wide: number;
  high: number;
}

export interface Camera<H = string> {
  home: H;
  eye: Vec;
  /** Right, up and ahead. */
  axes: Axes;
  /** Half the size of the picture at a distance of one. */
  tan: [number, number];
  /** Moves the middle of the picture away from text, in half pictures. */
  shift: [number, number];
}

export function cameraOf<H>(
  pose: Pose<H>,
  aspect: number,
  shift: [number, number],
  jitter = 0,
): Camera<H> {
  const ahead = mul(pose.back, -1);
  const right = unit(cross(ahead, pose.up));
  return {
    home: pose.home,
    eye: add(pose.target, mul(pose.back, pose.far)),
    axes: [right, cross(right, ahead), ahead],
    tan: [TAN * aspect, TAN],
    shift: [shift[0] + jitter, shift[1]],
  };
}

/** Where a place is in the picture, from -1 to 1, and how far ahead. */
export function project(
  camera: Omit<Camera, 'home'>,
  p: Vec,
): { x: number; y: number; ahead: number } {
  const d = sub(p, camera.eye);
  const [right, up, forward] = camera.axes;
  const ahead = dot(d, forward);
  return {
    x: dot(d, right) / (ahead * camera.tan[0]) + camera.shift[0],
    y: dot(d, up) / (ahead * camera.tan[1]) + camera.shift[1],
    ahead,
  };
}

/** Whether a ball lies between the eye and a place. */
export function hidden(camera: Pick<Camera, 'eye'>, p: Vec, center: Vec, radius: number): boolean {
  const way = sub(p, camera.eye);
  const far = len(way);
  const ray = mul(way, 1 / far);
  const to = sub(center, camera.eye);
  const along = dot(to, ray);
  if (along <= 0) return false;
  const off = len(sub(to, mul(ray, along)));
  // A little smaller, so that nothing on the ground hides itself.
  if (off >= radius * 0.9999) return false;
  return along - Math.sqrt(radius * radius - off * off) < far * 0.999;
}

/** From one pose to another, without losing sight of either target. */
export function between<H>(a: Pose<H>, b: Pose<H>, s: number): Pose<H> {
  if (s <= 0) return a;
  if (s >= 1) return b;
  const far = a.far * (b.far / a.far) ** s;
  // The target may only wander as fast as the eye moves away from it.
  const gap = b.far - a.far;
  const share = Math.abs(gap) > 0.2 * a.far ? (far - a.far) / gap : s;
  const back = around(a.back, b.back, s, a.up);
  const up = unit(beside(around(a.up, b.up, s, a.back), back));
  return { home: b.home, target: mixed(a.target, b.target, share), back, up, far };
}

/** Turns one direction into another at an even pace. */
function around(a: Vec, b: Vec, s: number, aside: Vec): Vec {
  const cos = Math.max(-1, Math.min(1, dot(a, b)));
  const angle = Math.acos(cos);
  if (angle < 1e-5) return b;
  // Exactly opposite there is no shortest way, so take the one over `aside`.
  const over = unit(beside(cos < -0.999 ? aside : b, a));
  return add(mul(a, Math.cos(angle * s)), mul(over, Math.sin(angle * s)));
}
