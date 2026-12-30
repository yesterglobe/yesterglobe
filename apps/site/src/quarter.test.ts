import { parseDate } from '@atlas/chronology';
import type { LonLat, SceneFile } from '@atlas/format';
import { describe, expect, it } from 'vitest';
import { drawQuarter, namesBelow } from './quarter.ts';

const day = (text: string) => parseDate(text).earliest;
const pump: LonLat = [-0.1366, 51.5133];
/** Metres east and north of the pump. */
const at = (east: number, north: number): LonLat => [
  pump[0] + east / (111_320 * Math.cos((pump[1] * Math.PI) / 180)),
  pump[1] + north / 111_320,
];
const file: SceneFile = {
  record: 'event:test',
  start: day('1854-08-19'),
  end: day('1854-10-01'),
  scene: {
    time: { start: '1854-08-19', end: '1854-10-01' },
    ground: 'ground.geojson',
    landmarks: [],
    crowds: [],
    gates: [],
    closer: 0,
    outbreak: {
      houses: 'houses.json',
      streets: 'streets.json',
      wells: [
        { id: 'near', name: { de: 'Pumpe', en: 'Pump' }, at: pump, suspect: true },
        { id: 'far', name: { de: 'Brunnen <2>', en: 'Well <2>' }, at: at(150, 60), suspect: false },
      ],
      clues: [],
    },
  },
  ground: {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { what: 'block', from: null, leaves: null, to: null },
        geometry: {
          type: 'MultiPolygon',
          coordinates: [[[at(-300, 10), at(300, 10), at(300, 90), at(-300, 90), at(-300, 10)]]],
        },
      },
      {
        type: 'Feature',
        properties: { what: 'street', from: null, leaves: null, to: null, name: 'Broad Street' },
        geometry: { type: 'MultiLineString', coordinates: [[at(-250, -40), at(250, -60)]] },
      },
    ],
  },
  outbreak: {
    houses: [
      {
        street: 'Broad Street',
        at: at(40, 10),
        facing: 180,
        seized: [day('1854-08-31'), day('1854-09-02'), null],
      },
    ],
    days: [{ t: day('1854-09-01'), seized: 3, died: 1 }],
    streets: {},
    ways: [{ from: pump, to: at(75, 0), width: 8, metres: [0, 75], well: 0 }],
  },
};
const draw = (date: string, view: { reach?: number; ways?: boolean } = {}) =>
  drawQuarter(file, { centre: pump, reach: 0.25, ...view }, day(date), 'de', 'Soho');
const strokes = (svg: string) => /class="dead"[^>]* d="([^"]*)"/.exec(svg)?.[1]?.split('M').length;

describe('the map of a quarter', () => {
  it('has one stroke for everybody who had fallen ill by that day', () => {
    expect(['1854-08-30', '1854-08-31', '1854-09-03'].map((d) => strokes(draw(d)))).toEqual([
      1, 2, 3,
    ]);
  });
  it('shows those without a known day when the worst is over', () => {
    expect(strokes(draw('1854-09-06'))).toBe(3);
    expect(strokes(draw('1854-09-07'))).toBe(4);
  });
  it('puts the dead behind the front of their house', () => {
    // The house stands north of the street, so its strokes go up.
    const heights = [...draw('1854-09-30').matchAll(/M\d+ (\d+)l/g)].map((m) => Number(m[1]));
    const [first = 0, second = 0] = heights.slice(-3);
    expect(second).toBeLessThan(first);
  });
  it('names the other wells only where they matter', () => {
    expect(draw('1854-09-05')).not.toContain('Brunnen');
    const svg = draw('1854-09-05', { ways: true });
    expect(svg).toContain('Brunnen &lt;2&gt;');
    expect(svg).toContain('class="ways near"');
  });
  it('writes the name of a street along it', () => {
    expect(draw('1854-09-05')).toMatch(/rotate\(2\.3 [\d ]+\)">Broad Street</);
  });
  it('does not show more paper than there is a map', () => {
    expect(draw('1854-09-05', { reach: 5 })).toBe(draw('1854-09-05', { reach: 0.3 }));
  });
});

describe('the names on a map of a town', () => {
  it('leaves out on a narrow screen what would cover another name or the key', () => {
    const near = [
      { name: 'Forum Romanum', at: [400, 100] as const },
      { name: 'Haus der Vettier', at: [420, 125] as const },
      { name: 'Hafen', at: [400, 300] as const },
    ].map(({ name, at: [x, y] }) => ({ name, at: [x, y] as [number, number] }));
    const svg = namesBelow(near, []);
    expect(svg.match(/<text/g)).toHaveLength(3);
    expect(svg).toMatch(/class="minor">Haus der Vettier/);
    expect(svg).not.toMatch(/class="minor">(Forum|Hafen)/);
  });
});
