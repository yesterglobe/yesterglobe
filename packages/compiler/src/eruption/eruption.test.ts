import { parseDate } from '@atlas/chronology';
import { type LonLat, Scene } from '@atlas/format';
import { describe, expect, it } from 'vitest';
import type { Point } from '../fire/plane.ts';
import { bury, NEVER, when } from './index.ts';
import { area, divide } from './lots.ts';

const block: Point[] = [
  [0, 0],
  [120, 0],
  [110, 45],
  [0, 40],
];

describe('the houses of a town of which only the blocks are known', () => {
  it('leaves no ground out and counts none twice', () => {
    const lots = divide(block);
    expect(lots.length).toBeGreaterThan(5);
    expect(lots.reduce((sum, lot) => sum + area(lot), 0)).toBeCloseTo(area(block), 3);
  });
  it('gives the same town every time', () => {
    expect(divide(block)).toEqual(divide(block));
  });
  it('sees no house in a leftover of the outline', () => {
    expect(
      divide([
        [0, 0],
        [4, 0],
        [4, 4],
      ]),
    ).toEqual([]);
  });
});

const name = { de: 'Name', en: 'Name' };
const told = { name, short: name, text: name };
const zone = '+00:58';
const [first, second] = ['0079-08-24T', '0079-08-25T'];
const eruption = Scene.shape.eruption.unwrap().parse({
  mountain: { name, at: [14.426, 40.821] },
  buildings: 'buildings.json',
  finds: 'finds.json',
  column: [
    { t: `${first}13:00${zone}`, km: 0 },
    { t: `${first}20:00${zone}`, km: 27 },
  ],
  layers: [
    {
      ...{ name, what: 'white', depth: 1.4 },
      time: { start: `${first}13:00${zone}`, end: `${first}20:00${zone}` },
    },
    {
      ...{ name, what: 'ash', depth: 1 },
      time: { start: `${second}07:30${zone}`, end: `${second}08:30${zone}` },
    },
  ],
  roofs: { from: 0.4, to: 0.6 },
  currents: [
    {
      id: 'wall',
      ...told,
      at: [14.487, 40.754],
      t: `${second}06:30${zone}`,
      minutes: 5,
      stopped: true,
    },
    { id: 'town', ...told, at: [14.487, 40.751], t: `${second}07:30${zone}`, minutes: 15 },
  ],
  reached: [{ id: 'baiae', name, at: [14.07, 40.82], t: `${second}08:00${zone}` }],
});
const corners: LonLat[] = [
  [14.486, 40.75],
  [14.488, 40.75],
  [14.488, 40.7506],
  [14.486, 40.7506],
];
const ground = [
  {
    type: 'Feature' as const,
    properties: { what: 'block' as const, from: null, leaves: null, to: null },
    geometry: {
      type: 'MultiPolygon' as const,
      coordinates: [[[...corners, corners[0] as LonLat]]],
    },
  },
];
const start = parseDate(`${first}00:00${zone}`).earliest;
const build = (more: Partial<typeof eruption> = {}) =>
  bury({ ...eruption, ...more }, [], [], ground, start, undefined);

describe('how a town was buried', () => {
  it('counts minutes in the time of the place', () => {
    const { column, layers, currents } = build();
    expect(column.map(({ minute }) => minute)).toEqual([780, 1200]);
    expect(layers.map(({ from, to }) => [from, to])).toEqual([
      [780, 1200],
      [1890, 1950],
    ]);
    expect(currents.map(({ minute }) => minute)).toEqual([1830, 1890]);
  });
  it('lets each roof give way when enough pumice lies on it', () => {
    const minutes = build().lots.map(([, minute]) => minute ?? 0);
    expect(minutes.length).toBeGreaterThan(5);
    // 40 to 60 centimetres at 20 centimetres an hour.
    expect(Math.min(...minutes)).toBeGreaterThanOrEqual(900);
    expect(Math.max(...minutes)).toBeLessThanOrEqual(960);
    expect(new Set(minutes).size).toBeGreaterThan(3);
  });
  it('lets the strongest roofs hold', () => {
    const held = (share: number) =>
      build({ roofs: { from: 0.4, to: 0.6, held: share } }).lots.filter(([, m]) => m === NEVER);
    expect(held(0)).toHaveLength(0);
    expect(held(1)).toHaveLength(build().lots.length);
  });
  it('counts no ash, which came when the roofs had fallen', () => {
    const { layers } = build();
    expect(when(layers, 1.4)).toBe(1200);
    expect(when(layers, 1.5)).toBe(NEVER);
  });
  it('knows how far a cloud came, in metres towards the mountain', () => {
    const [wall, town] = build().currents;
    expect(wall?.stopped).toBeGreaterThan(300);
    expect(wall?.stopped).toBeLessThan(500);
    expect(town?.stopped).toBeNull();
  });
  it('keeps the words of a place only if there are some', () => {
    expect(build().reached).toEqual([{ id: 'baiae', name, at: [14.07, 40.82], minute: 1920 }]);
  });
});
