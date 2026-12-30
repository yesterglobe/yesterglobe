import type { EruptionFile } from '@atlas/format';
import { describe, expect, it } from 'vitest';
import { cloudAt, columnAt, depthAt, found, gloomAt, knownFrom, pallAt } from './hours.ts';

const name = { de: 'Name', en: 'Name' };
const place = { name, at: [14.49, 40.75] as [number, number], short: name, text: name };
const eruption: EruptionFile = {
  origin: [14.49, 40.75],
  mountain: { name, at: [14.43, 40.82] },
  uphill: [-0.5, -0.87],
  lots: [],
  buildings: [],
  layers: [
    { name, what: 'white', from: 60, to: 480, depth: 1.4 },
    { name, what: 'grey', from: 480, to: 1080, depth: 1.4 },
    { name, what: 'ash', from: 1110, to: 1140, depth: 0.8 },
  ],
  currents: [
    { ...place, id: 'wall', minute: 1050, minutes: 5, stopped: 300 },
    { ...place, id: 'town', minute: 1110, minutes: 15, stopped: null },
  ],
  column: [
    { minute: 60, km: 0 },
    { minute: 480, km: 27 },
    { minute: 1080, km: 33 },
    { minute: 1110, km: 0 },
  ],
  reached: [],
  places: [],
  finds: [
    { id: 'house', name, at: place.at, people: 3, layer: 'pumice' },
    { id: 'garden', name, at: place.at, people: 13, layer: 'current' },
  ],
};

describe('the hours of an eruption', () => {
  it('lets the layers grow one after the other', () => {
    expect(depthAt(eruption, 0)).toBe(0);
    expect(depthAt(eruption, 270)).toBeCloseTo(0.7);
    expect(depthAt(eruption, 780)).toBeCloseTo(2.1);
    expect(depthAt(eruption, 5000)).toBeCloseTo(3.6);
  });
  it('knows how high the cloud stands, and that there was none before', () => {
    expect([0, 60, 270, 480, 5000].map((m) => columnAt(eruption, m))).toEqual([0, 0, 13.5, 27, 0]);
  });
  it('leaves something in the sky when the column has fallen in', () => {
    expect(pallAt(eruption, 270)).toEqual({ km: 13.5, left: 1 });
    expect(pallAt(eruption, 1200).km).toBe(33);
    expect(pallAt(eruption, 1200).left).toBeLessThan(1);
    expect(pallAt(eruption, 3000).left).toBe(0);
  });
  it('stops one hot cloud at the wall and sends the next over the town', () => {
    expect(cloudAt(eruption, 900)).toBeNull();
    expect(cloudAt(eruption, 1053)?.front).toBe(300);
    expect(cloudAt(eruption, 1113)?.front).toBeLessThan(-1000);
    expect(cloudAt(eruption, 1300)).toBeNull();
  });
  it('shows nobody before the hour in which they must have been dead', () => {
    expect([0, 1079, 1080, 1109, 1110].map((m) => found(eruption, m))).toEqual([0, 0, 3, 3, 16]);
  });
  it('waits for the last ash where nobody noted in which layer people lay', () => {
    expect(knownFrom(eruption, 'pumice')).toBe(1080);
    expect(knownFrom(eruption, 'current')).toBe(1110);
    expect(knownFrom(eruption, 'unknown')).toBe(1140);
  });
  it('turns the morning around the bay into night, but only after the column has fallen in', () => {
    const reached = [{ ...place, id: 'far', minute: 1200 }];
    const dark = [0, 1080, 1140, 1200, 1290, 1620, 5000].map((m) =>
      gloomAt({ ...eruption, reached }, m),
    );
    expect(dark).toEqual([0, 0, 0.5, 1, 1, 0, 0]);
    expect(gloomAt(eruption, 1200)).toBe(0);
  });
});
