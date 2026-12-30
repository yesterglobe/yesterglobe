import { parseDate } from '@atlas/chronology';
import type { LonLat, SceneFile } from '@atlas/format';
import { describe, expect, it } from 'vitest';
import { drawFire } from './fire.ts';

const day = (text: string) => parseDate(text, 'julian').earliest;
const bakery: LonLat = [-0.0858, 51.51];
const at = (east: number, north: number): LonLat => [
  bakery[0] + east / (111_320 * Math.cos((bakery[1] * Math.PI) / 180)),
  bakery[1] + north / 111_320,
];
const start = day('1666-09-01');
const minute = (text: string) => (day(text) - start) * 1440;
const file: SceneFile = {
  record: 'event:test',
  start,
  end: day('1666-09-30'),
  clock: { minutes: 0, name: { de: 'Ortszeit', en: 'local time' }, days: -10 },
  scene: {
    time: '1666-09',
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
        properties: { what: 'block', from: null, leaves: null, to: null, burnt: true },
        geometry: {
          type: 'MultiPolygon',
          coordinates: [[[at(-300, 0), at(300, 0), at(300, 90), at(-300, 90), at(-300, 0)]]],
        },
      },
    ],
  },
  fire: {
    origin: bakery,
    field: {
      west: -24,
      north: -12,
      step: 12,
      columns: 4,
      minutes: ['1666-09-02T05:00Z', '1666-09-02T09:00Z', '1666-09-03T05:00Z']
        .map(minute)
        .concat(-1),
    },
    houses: [],
    buildings: [],
    places: [
      {
        id: 'bakery',
        name: { de: 'Bäckerei <1>', en: 'Bakery <1>' },
        at: bakery,
        t: day('1666-09-02T01:00Z'),
        vague: false,
        what: 'begins',
        short: { de: 'Sonntag', en: 'Sunday' },
        text: { de: 'Hier beginnt es.', en: 'It starts here.' },
      },
    ],
    wind: [],
  },
};
const draw = (t: string, locale: 'de' | 'en' = 'de') =>
  drawFire(file, { centre: bakery, reach: 0.3 }, day(t), locale, 'London');
const areas = (svg: string) =>
  [...svg.matchAll(/<path class="burnt"[^>]* d="([^"]*)"/g)].map(([, d]) => d?.split('M').length);

describe('the map of a city that burned', () => {
  it('shows only what had burned by then', () => {
    expect(areas(draw('1666-09-02'))).toEqual([]);
    expect(areas(draw('1666-09-02T12:00Z'))).toHaveLength(1);
    expect(areas(draw('1666-09-04'))).toHaveLength(2);
  });
  it('joins neighbours that burned on the same day', () => {
    expect(areas(draw('1666-09-04'))).toEqual([2, 2]);
  });
  it('names the days in the calendar of the place', () => {
    expect(draw('1666-09-04')).toContain('>2. September<');
    expect(draw('1666-09-04', 'en')).toContain('>3 September<');
  });
  it('names the places somebody told about', () => {
    expect(draw('1666-09-04')).toContain('Bäckerei &lt;1&gt;');
  });
});
