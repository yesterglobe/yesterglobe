import type { LonLat } from '@atlas/format';
import { expect, test } from 'vitest';
import { circleAround, roundFrom } from './circle.ts';
import { stereographic } from './map.ts';

/** The same lines in every run, all over the world and up to some thousand kilometres long. */
function* lines(count: number): Generator<LonLat[]> {
  let seed = 7;
  const random = () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
  for (let i = 0; i < count; i++) {
    let [lon, lat] = [random() * 360 - 180, random() * 170 - 85];
    const step = random() * 6;
    yield Array.from({ length: 2 + Math.floor(random() * 8) }, (): LonLat => {
      lon = Math.max(-180, Math.min(180, lon + (random() - 0.5) * step));
      lat = Math.max(-90, Math.min(90, lat + (random() - 0.5) * step));
      return [lon, lat];
    });
  }
}

test('no point of a line lies outside of its circle, wherever the map looks', () => {
  const places: LonLat[] = [
    [23.7, 38],
    [-150, -40],
    [179, 66],
    [0, 0],
  ];
  let checked = 0;
  for (const centre of places) {
    const [round, project] = [roundFrom(centre), stereographic(centre)];
    for (const line of lines(500)) {
      const circle = round(circleAround(line));
      if (!circle) continue;
      const [x, y, radius] = circle;
      for (const point of line) {
        const [px, py] = project(...point);
        expect(Math.hypot(px - x, py - y)).toBeLessThanOrEqual(radius);
        checked++;
      }
    }
  }
  expect(checked).toBeGreaterThan(5000);
});

test('a circle on the other end of the world has no place on the map', () => {
  const far = circleAround([
    [-157, -38],
    [-156, -37],
  ]);
  expect(roundFrom([23.7, 38])(far)).toBeNull();
});

test('a line around the whole globe is never left out', () => {
  const equator = circleAround([
    [0, 0],
    [90, 0],
    [180, 0],
    [-90, 0],
  ]);
  expect(equator[3]).toBeGreaterThanOrEqual(Math.PI / 2);
  expect(roundFrom([10, 50])(equator)).toBeNull();
});
