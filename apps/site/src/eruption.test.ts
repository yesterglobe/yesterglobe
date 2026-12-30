import { parseDate } from '@atlas/chronology';
import type { LonLat, SceneFile } from '@atlas/format';
import { describe, expect, it } from 'vitest';
import { drawEruption } from './eruption.ts';

const day = (text: string) => parseDate(text).earliest;
const forum: LonLat = [14.4848, 40.7494];
const at = (east: number, north: number): LonLat => [
  forum[0] + east / (111_320 * Math.cos((forum[1] * Math.PI) / 180)),
  forum[1] + north / 111_320,
];
const start = day('0079-08-24');
const name = { de: 'Forum <1>', en: 'Forum <1>' };
const file: SceneFile = {
  record: 'event:test',
  start,
  end: day('0079-08-28'),
  scene: {
    time: '0079-08',
    ground: 'ground.geojson',
    landmarks: [],
    crowds: [],
    gates: [],
    closer: 0,
  },
  ground: {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { what: 'block', from: null, leaves: null, to: null },
        geometry: {
          type: 'MultiPolygon',
          coordinates: [[[at(-500, 0), at(500, 0), at(500, 90), at(-500, 90), at(-500, 0)]]],
        },
      },
    ],
  },
  eruption: {
    origin: forum,
    mountain: { name, at: [14.426, 40.821] },
    uphill: [-0.5, -0.87],
    lots: [],
    buildings: [],
    layers: [
      { name, what: 'white', from: 780, to: 1860, depth: 2.8 },
      { name, what: 'ash', from: 1890, to: 1950, depth: 1 },
    ],
    currents: [
      {
        id: 'town',
        name,
        at: forum,
        short: name,
        text: name,
        minute: 1890,
        minutes: 15,
        stopped: null,
      },
    ],
    column: [],
    reached: [],
    places: [{ id: 'forum', name, at: forum, short: name, text: name }],
    finds: [
      { id: 'house', name, at: at(100, 20), people: 4, layer: 'pumice' },
      { id: 'garden', name, at: at(200, -90), people: 13, layer: 'current' },
      { id: 'far', name, at: at(9000, 0), people: 50, layer: 'current' },
    ],
  },
};
const draw = (t: string, locale: 'de' | 'en' = 'de') =>
  drawEruption(file, null, day(t), locale, 'Pompeji');
const dots = (svg: string, layer: string) =>
  [...svg.matchAll(new RegExp(`class="found ${layer}"[^>]* r="21"`, 'g'))].length;

describe('the map of a buried town', () => {
  it('has a dot for everybody who was found within the map', () => {
    const svg = draw('0079-08-28');
    expect([dots(svg, 'pumice'), dots(svg, 'current')]).toEqual([4, 13]);
  });
  it('shows nobody before the hour in which they must have been dead', () => {
    expect(dots(draw('0079-08-25T06:00Z'), 'pumice')).toBe(0);
    const morning = draw('0079-08-25T07:10Z');
    expect([dots(morning, 'pumice'), dots(morning, 'current')]).toEqual([4, 0]);
  });
  it('says what the colours mean, and only those it uses', () => {
    expect(draw('0079-08-28')).toContain('>In der Asche des zweiten Tages<');
    expect(draw('0079-08-28', 'en')).toContain('>In the pumice of the first day<');
    expect(draw('0079-08-28')).not.toContain('Schicht unbekannt');
  });
  it('names the places somebody told about', () => {
    expect(draw('0079-08-28')).toContain('Forum &lt;1&gt;');
  });
});
