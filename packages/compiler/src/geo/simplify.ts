import type { LonLat } from '@atlas/format';

/** Douglas-Peucker with fixed end points, iterative so that long coasts do not overflow the stack. */
export function simplifyLine(points: readonly LonLat[], tolerance: number): LonLat[] {
  if (points.length <= 2) return [...points];
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  const limit = tolerance * tolerance;
  for (let range = stack.pop(); range; range = stack.pop()) {
    const [first, last] = range;
    let worst = -1;
    let distance = limit;
    for (let i = first + 1; i < last; i++) {
      const d = squaredDistance(
        points[i] as LonLat,
        points[first] as LonLat,
        points[last] as LonLat,
      );
      if (d > distance) {
        distance = d;
        worst = i;
      }
    }
    if (worst > 0) {
      keep[worst] = 1;
      stack.push([first, worst], [worst, last]);
    }
  }
  return points.filter((_, i) => keep[i] === 1);
}

/** Squared distance in degrees with longitudes scaled to the local latitude. */
function squaredDistance(p: LonLat, a: LonLat, b: LonLat): number {
  const k = Math.max(0.1, Math.cos((p[1] * Math.PI) / 180));
  const dx = (b[0] - a[0]) * k;
  const dy = b[1] - a[1];
  const length = dx * dx + dy * dy;
  let t = length === 0 ? 0 : ((p[0] - a[0]) * k * dx + (p[1] - a[1]) * dy) / length;
  t = Math.max(0, Math.min(1, t));
  const ex = (p[0] - a[0]) * k - t * dx;
  const ey = p[1] - a[1] - t * dy;
  return ex * ex + ey * ey;
}
