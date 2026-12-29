import type { LonLat } from '@atlas/format';

export const EARTH_KM = 6371;
export const RAD = Math.PI / 180;

/**
 * The circle on the globe that a line stays in: its middle as a unit vector, and its reach in
 * radians. A map asks the circle first, and most lines of the world need no second look.
 */
export type Circle = [x: number, y: number, z: number, reach: number];

const vector = ([lon, lat]: LonLat): [number, number, number] => [
  Math.cos(lat * RAD) * Math.cos(lon * RAD),
  Math.cos(lat * RAD) * Math.sin(lon * RAD),
  Math.sin(lat * RAD),
];
const between = (a: readonly number[], b: readonly number[]) =>
  Math.acos(
    Math.max(
      -1,
      Math.min(
        1,
        (a[0] ?? 0) * (b[0] ?? 0) + (a[1] ?? 0) * (b[1] ?? 0) + (a[2] ?? 0) * (b[2] ?? 0),
      ),
    ),
  );

export const circleAround = (points: LonLat[]): Circle =>
  circleAroundAll(points.map((p): Circle => [...vector(p), 0]));

/** Not the smallest circle that holds all of these, but one that surely does. */
export function circleAroundAll(circles: Circle[]): Circle {
  const sum = [0, 1, 2].map((axis) => circles.reduce((s, c) => s + (c[axis] ?? 0), 0));
  const length = Math.hypot(...sum);
  // What lies all around the globe has no middle.
  if (length < 1e-6) return [0, 0, 1, Math.PI];
  const [x = 0, y = 0, z = 0] = sum.map((n) => n / length);
  const reach = circles.reduce((far, c) => Math.max(far, between([x, y, z], c) + c[3]), 0);
  // A hair more, because the angle of two points close to each other is not exact.
  return [x, y, z, reach + 1e-6];
}

/** The angle between a place and the middle of a circle. */
export const angleFrom = (centre: LonLat) => {
  const middle = vector(centre);
  return (circle: Circle) => between(middle, circle);
};

/** Where a circle on the globe lies in kilometres from the centre. This projection keeps it round. */
export function roundFrom(
  centre: LonLat,
): (circle: Circle) => [x: number, y: number, radius: number] | null {
  const middle = vector(centre);
  const [lon, lat] = [centre[0] * RAD, centre[1] * RAD];
  const east = [-Math.sin(lon), Math.cos(lon)] as const;
  const north = [
    -Math.sin(lat) * Math.cos(lon),
    -Math.sin(lat) * Math.sin(lon),
    Math.cos(lat),
  ] as const;
  return (circle) => {
    const [x, y, z, reach] = circle;
    const angle = between(middle, circle);
    // On the other end of the world everything becomes endless.
    if (angle + reach > 3 || angle < 1e-6) return null;
    const near = 2 * EARTH_KM * Math.tan((angle - reach) / 2);
    const far = 2 * EARTH_KM * Math.tan((angle + reach) / 2);
    const away = (near + far) / 2 / Math.sin(angle);
    return [
      (x * east[0] + y * east[1]) * away,
      (x * north[0] + y * north[1] + z * north[2]) * away,
      (far - near) / 2,
    ];
  };
}
