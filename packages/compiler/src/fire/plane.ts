import type { LonLat } from '@atlas/format';

/** Metres to the east and to the south. */
export type Point = [number, number];

const EARTH = 40_075_016.7;

/** The same flat piece of the world that the map draws, so that nothing shifts against it. */
export function planeOf([lon, lat]: LonLat): (at: LonLat) => Point {
  const across = EARTH * Math.cos((lat * Math.PI) / 180);
  const down = (degrees: number) =>
    -Math.log(Math.tan(Math.PI / 4 + (degrees * Math.PI) / 360)) / (2 * Math.PI);
  return (at) => [((at[0] - lon) / 360) * across, (down(at[1]) - down(lat)) * across];
}

/** Whether a point lies in a shape. A hole is a ring as well, so it counts twice. */
export function isIn(rings: readonly (readonly Point[])[], [x, y]: Point): boolean {
  let odd = false;
  for (const ring of rings)
    for (const [i, b] of ring.entries()) {
      const a = ring[i - 1] ?? ring.at(-1) ?? b;
      if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0])
        odd = !odd;
    }
  return odd;
}
