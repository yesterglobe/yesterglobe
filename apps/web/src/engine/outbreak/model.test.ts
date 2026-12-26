import { parseDate } from '@atlas/chronology';
import type { LonLat, SceneFile } from '@atlas/format';
import { describe, expect, it } from 'vitest';
import { modelOf, SIZE } from './model.ts';

const day = (text: string) => parseDate(text).earliest;
const pump: LonLat = [-0.1366, 51.5133];
/** Metres east and north of the pump. */
const at = (east: number, north: number): LonLat => [
  pump[0] + east / (111_320 * Math.cos((pump[1] * Math.PI) / 180)),
  pump[1] + north / 111_320,
];

const scene = (outbreak: Partial<NonNullable<SceneFile['outbreak']>> = {}): SceneFile => ({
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
        { id: 'far', name: { de: 'Fern', en: 'Far' }, at: at(200, 0), suspect: false },
        {
          id: 'near',
          name: { de: 'Nah', en: 'Near' },
          at: pump,
          suspect: true,
          closed: { t: '1854-09-08' },
        },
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
          coordinates: [[[at(10, 10), at(40, 10), at(40, 30), at(10, 30), at(10, 10)]]],
        },
      },
    ],
  },
  outbreak: {
    houses: [],
    days: [{ t: day('1854-09-01'), seized: 3, died: 1 }],
    streets: {},
    ways: [],
    ...outbreak,
  },
});

describe('the shapes of an outbreak', () => {
  it('lie in metres around the well that the story is about', () => {
    const model = modelOf(scene());
    expect(model?.wells.map(({ at: [x] }) => Math.round(x))).toEqual([200, 0]);
    expect(model?.bounds.map(Math.round)).toEqual([0, -30, 40, 0]);
    expect(model?.wells[1]?.closed).toBe(day('1854-09-08') + 0.5);
  });
  it('close a block with a roof and four walls', () => {
    const model = modelOf(scene());
    expect(model?.roofs).toHaveLength(6 * SIZE.roof);
    expect(model?.walls).toHaveLength(4 * SIZE.wall);
  });
  it('have one light for every person, the first ones below', () => {
    const [early, late] = [day('1854-09-01') + 0.5, day('1854-09-04') + 0.5];
    const house = { street: 'Broad Street', at: at(5, 5), facing: 0, seized: [late, null, early] };
    const people = modelOf(scene({ houses: [house] }))?.people ?? [];
    expect(people).toHaveLength(3 * SIZE.person);
    const lights = [0, 1, 2].map((i) => [...people.slice(i * SIZE.person, (i + 1) * SIZE.person)]);
    expect(lights.map((light) => light[4])).toEqual([0, 1, 2]);
    const moments = lights.map((light) => light[5] ?? 0);
    expect(moments).toEqual(moments.toSorted((a, b) => a - b));
    // Whose day nobody knows is drawn in another way.
    expect(lights.filter((light) => light[6] === 0)).toHaveLength(1);
  });
  it('mark where two wells are equally far', () => {
    const half = { to: at(100, 0), width: 8, metres: [0, 100] as [number, number] };
    const model = modelOf(
      scene({
        ways: [
          { ...half, from: at(200, 0), well: 0 },
          { ...half, from: pump, well: 1 },
        ],
      }),
    );
    expect(model?.meets).toHaveLength(SIZE.meet);
    expect(model?.meets[0]).toBeCloseTo(100, 0);
    expect(model?.farthest).toBe(100);
  });
  it('are missing where a scene tells of something else', () => {
    const file = scene();
    const { outbreak: _, ...rest } = file;
    expect(modelOf(rest)).toBeNull();
  });
});
