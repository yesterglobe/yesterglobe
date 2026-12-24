import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseDate } from '@atlas/chronology';
import {
  type AtlasRecord,
  decodePack,
  type FrontMeta,
  type LonLat,
  RecordSchema,
} from '@atlas/format';
import { describe, expect, it } from 'vitest';
import { DATASETS_DIR } from '../paths.ts';
import {
  buildFront,
  chapterOf,
  mercator,
  reachInOrder,
  signedDistance,
  winsBack,
} from './front.ts';
import type { TerritoryRow } from './territories.ts';

const STEP = 360 / 2 ** 22;
const grid = ([lon, lat]: LonLat): [number, number] => [
  Math.round((lon + 180) / STEP),
  Math.round((lat + 90) / STEP),
];

/** Day of arrival at a place, read from the raster as the browser does. */
function reader(bytes: Uint8Array) {
  const pack = decodePack<FrontMeta>(bytes.slice().buffer as ArrayBuffer);
  const { width, height, bounds } = pack.meta;
  const field = pack.block<Uint16Array>('field').slice();
  for (let i = 0; i < field.length; i++) {
    const before = i % width === 0 ? (field[i - width] ?? 0) : (field[i - 1] ?? 0);
    field[i] = ((field[i] ?? 0) + before) & 0xffff;
  }
  return {
    meta: pack.meta,
    at(place: LonLat): number {
      const [x, y] = mercator(place);
      const i = Math.floor(((x - bounds[0]) / (bounds[2] - bounds[0])) * width);
      const j = Math.floor(((y - bounds[1]) / (bounds[3] - bounds[1])) * height);
      return pack.meta.start + (field[j * width + i] ?? 0) / pack.meta.unitsPerDay;
    },
  };
}

const square: TerritoryRow = {
  entity: 'land',
  name: { de: 'Land', en: 'Land' },
  dataset: 'test',
  from: parseDate('1938').earliest,
  to: parseDate('1940').earliest,
  polygons: [
    [
      (
        [
          [10, 50],
          [14, 50],
          [14, 53],
          [10, 53],
          [10, 50],
        ] as LonLat[]
      ).map(grid),
    ],
  ],
};

function campaign(advance: object): AtlasRecord {
  return RecordSchema.parse({
    id: 'test:campaign',
    kind: 'operation.campaign',
    title: { de: 'Feldzug', en: 'Campaign' },
    time: { start: '1939-09-01', end: '1939-09-20' },
    components: {
      advance: {
        actor: 'state:a',
        against: ['state:b'],
        theatre: { dataset: 'test', entities: ['land'], at: '1939-09-01' },
        origin: [
          {
            t: '1939-09-01',
            line: [
              [10, 50],
              [10, 53],
            ],
          },
        ],
        anchors: [
          { place: 'A', at: [11, 51.5], t: '1939-09-05' },
          { place: 'B', at: [12, 51.5], t: '1939-09-09' },
          { place: 'C', at: [13, 51.5], t: '1939-09-13' },
        ],
        ...advance,
      },
    },
  }) as AtlasRecord;
}

describe('fronts', () => {
  it('starts on the line of departure and reaches every place on its day', () => {
    const front = reader(buildFront(campaign({}), [square], '#fff'));
    expect(front.at([10.02, 51.5])).toBeLessThan(parseDate('1939-09-02').earliest);
    for (const [lon, day] of [
      [11, '05'],
      [12, '09'],
      [13, '13'],
    ] as const) {
      const noon = parseDate(`1939-09-${day}`).earliest + 0.5;
      expect(Math.abs(front.at([lon, 51.5]) - noon)).toBeLessThan(0.5);
    }
  });

  it('runs through all parts of a divided state', () => {
    const half = (name: string, west: number, east: number): TerritoryRow => ({
      ...square,
      name: { de: name, en: name },
      part: true,
      polygons: [
        [
          (
            [
              [west, 50],
              [east, 50],
              [east, 53],
              [west, 53],
              [west, 50],
            ] as LonLat[]
          ).map(grid),
        ],
      ],
    });
    const whole = reader(buildFront(campaign({}), [square], '#fff'));
    const parts = reader(
      buildFront(campaign({}), [half('West', 10, 12), half('East', 12, 14)], '#fff'),
    );
    expect(parts.meta.bounds).toEqual(whole.meta.bounds);
    expect(parts.at([13, 51.5])).toBeCloseTo(whole.at([13, 51.5]), 1);
  });

  it('tells the globe in the borders of which day it moves, not only when it starts', () => {
    const theatre = { dataset: 'test', entities: ['land'], at: '1939-09-04' };
    const { meta } = reader(buildFront(campaign({ theatre }), [square], '#fff'));
    expect(meta.start).toBe(parseDate('1939-09-01').earliest);
    expect(meta.theatre.at).toBe(parseDate('1939-09-04').earliest);
  });

  it('keeps a pocket open until it falls', () => {
    const pockets = [
      { place: 'P', at: [11.5, 51.5], radiusKm: 15, encircled: '1939-09-07', fell: '1939-09-18' },
    ];
    const front = reader(buildFront(campaign({ pockets }), [square], '#fff'));
    expect(front.at([11.5, 51.5])).toBeGreaterThan(parseDate('1939-09-18').earliest);
    expect(front.at([11.5, 51.9])).toBeLessThan(parseDate('1939-09-10').earliest);
  });

  it('is not held back by a town that falls with its pocket', () => {
    const pockets = [
      { place: 'P', at: [11.5, 51.5], radiusKm: 15, encircled: '1939-09-07', fell: '1939-09-18' },
    ];
    const anchors = [
      { place: 'A', at: [11, 51.5], t: '1939-09-05' },
      { place: 'P', at: [11.5, 51.5], t: '1939-09-18' },
      { place: 'B', at: [12, 51.5], t: '1939-09-09' },
    ];
    const front = reader(buildFront(campaign({ pockets, anchors }), [square], '#fff'));
    expect(front.at([11.5, 51.5])).toBeGreaterThan(parseDate('1939-09-18').earliest);
    expect(front.at([11.5, 51.9])).toBeLessThan(parseDate('1939-09-10').earliest);
    expect(front.meta.places.map((place) => place.name)).toEqual(['A', 'P', 'B']);
  });

  it('keeps the dates of a campaign that lasts for months', () => {
    const anchors = [
      { place: 'A', at: [11, 51.5], t: '1939-09-20' },
      { place: 'B', at: [12, 51.5], t: '1939-11-20' },
      { place: 'C', at: [13, 51.5], t: '1940-02-20' },
    ];
    const front = reader(
      buildFront(campaign({ anchors, heldUntil: '1940-03-15' }), [square], '#fff'),
    );
    for (const { at, t } of anchors)
      expect(Math.abs(front.at(at as [number, number]) - parseDate(t).earliest)).toBeLessThan(2);
  });

  it('does not cross the limit of advance', () => {
    const front = reader(
      buildFront(
        campaign({
          limit: [
            [13.5, 49],
            [13.5, 54],
          ],
        }),
        [square],
        '#fff',
      ),
    );
    expect(front.at([13.9, 51.5])).toBeGreaterThan(parseDate('1939-10-15').earliest);
  });

  it('knows its side of a limit that winds past the middle of all places', () => {
    const anchors = [
      { place: 'A', at: [10.4, 50.2], t: '1939-09-04' },
      { place: 'B', at: [10.4, 52.8], t: '1939-09-04' },
      { place: 'C', at: [12, 50.2], t: '1939-09-09' },
      { place: 'D', at: [12, 52.8], t: '1939-09-09' },
    ];
    const limit = [
      [12.5, 49],
      [12.5, 50.6],
      [10.6, 51.2],
      [10.6, 51.8],
      [12.5, 52.4],
      [12.5, 54],
    ];
    const front = reader(buildFront(campaign({ anchors, limit }), [square], '#fff'));
    expect(front.at([12, 50.2])).toBeLessThan(parseDate('1939-09-11').earliest);
    expect(front.at([12, 51.5])).toBeGreaterThan(parseDate('1939-10-15').earliest);
  });

  it('rests when its campaign is over, though its result stays on the map', () => {
    const { meta } = reader(buildFront(campaign({ heldUntil: '1940-03-15' }), [square], '#fff'));
    expect(meta.rest).toBe(parseDate('1939-09-20').latest);
    expect(meta.end).toBeGreaterThan(meta.rest);
  });

  it('only holds what it has when every place had fallen before', () => {
    const anchors = [
      { place: 'A', at: [11, 51.5], t: '1938-03-05' },
      { place: 'B', at: [11.5, 50.5], t: '1938-04-09' },
      { place: 'C', at: [12, 52.5], t: '1938-05-13' },
    ];
    const limit = [
      [12.5, 49.9],
      [12.5, 53.1],
    ];
    const held = campaign({ anchors, limit, heldUntil: '1940-03-15' });
    const front = reader(buildFront(held, [square], '#fff'));
    for (const lon of [10.05, 11, 12, 12.4])
      expect(front.at([lon, 51.5])).toBe(parseDate('1939-09-01').earliest);
    expect(front.at([12.7, 51.5])).toBeGreaterThan(parseDate('1940-03-15').latest);
  });

  it('counts the days on when another group of fronts takes over', () => {
    const chapter = (t: string, heldUntil: string, width: number, entity = 'land') =>
      campaign({
        theatre: {
          dataset: 'test',
          entities: [entity],
          at: '1939-09-01',
          bbox: [9, 50, width, 53],
        },
        origin: [
          {
            t,
            line: [
              [10, 50],
              [10, 53],
            ],
          },
        ],
        heldUntil,
      });
    const first = chapter('1939-09-01', '1940-03-15', 15);
    const second = chapter('1940-03-15', '1941-01-01', 14);
    const third = chapter('1941-01-01', '1942-01-01', 13);
    const all = [third, first, chapter('1940-02-01', '1942-01-01', 12), second];
    const start = parseDate('1939-09-01').earliest;
    expect(chapterOf(first, all)).toEqual({ since: start, passes: true });
    expect(chapterOf(third, all)).toEqual({ since: start, passes: false });
    expect(chapterOf(third, [third, first]).since).toBe(parseDate('1941-01-01').earliest);
    const elsewhere = chapter('1940-03-15', '1941-01-01', 14, 'other');
    expect(chapterOf(first, [first, elsewhere]).passes).toBe(false);
  });

  it('does not count on where another front of the same country ended elsewhere', () => {
    const chapter = (t: string, heldUntil: string, west: number, east: number) =>
      campaign({
        theatre: {
          dataset: 'test',
          entities: ['land'],
          at: '1939-09-01',
          bbox: [west, 50, east, 53],
        },
        origin: [
          {
            t,
            line: [
              [west, 50],
              [west, 53],
            ],
          },
        ],
        heldUntil,
      });
    const east = chapter('1944-07-17', '1945-01-12', 18, 24);
    const west = chapter('1945-01-12', '1945-05-09', 6, 16);
    expect(chapterOf(west, [east, west]).since).toBe(parseDate('1945-01-12').earliest);
    expect(chapterOf(east, [east, west]).passes).toBe(false);
  });

  it('gets more columns in a wide theatre, so that the line stays as fine', () => {
    const cell = (bbox: number[]) => {
      const theatre = { dataset: 'test', entities: ['land'], at: '1939-09-01', bbox };
      const { meta } = reader(buildFront(campaign({ theatre }), [square], '#fff'));
      return { columns: meta.width, km: (((bbox[2] ?? 0) - (bbox[0] ?? 0)) * 69) / meta.width };
    };
    expect(cell([9, 50, 15, 53]).columns).toBe(384);
    expect(cell([0, 40, 40, 62]).columns).toBeGreaterThan(384);
    expect(cell([0, 40, 40, 62]).km).toBeLessThan(4.5);
  });

  it('stands still on a line and then moves on', () => {
    const halts = [
      {
        from: '1939-09-05',
        until: '1939-09-12',
        line: [
          [11.2, 50],
          [11.2, 53],
        ],
      },
    ];
    const anchors = [
      { place: 'A', at: [10.6, 51.5], t: '1939-09-03' },
      { place: 'B', at: [12, 51.5], t: '1939-09-14' },
      { place: 'C', at: [13, 51.5], t: '1939-09-17' },
    ];
    const front = reader(buildFront(campaign({ halts, anchors }), [square], '#fff'));
    for (const lat of [50.5, 51.5, 52.5]) {
      expect(front.at([11.12, lat])).toBeLessThan(parseDate('1939-09-06').earliest);
      expect(front.at([11.28, lat])).toBeGreaterThan(parseDate('1939-09-11').earliest);
    }
  });

  it('leaves a line behind another one on its day, not after waiting twice', () => {
    const halts = [
      {
        from: '1939-09-05',
        until: '1939-09-19',
        line: [
          [11.2, 50],
          [11.2, 53],
        ],
      },
      {
        from: '1939-09-22',
        until: '1939-09-24',
        line: [
          [11.9, 50],
          [11.9, 53],
        ],
      },
    ];
    const anchors = [
      { place: 'A', at: [10.6, 51.5], t: '1939-09-03' },
      { place: 'B', at: [12.6, 51.5], t: '1939-09-27' },
      { place: 'C', at: [13.4, 51.5], t: '1939-09-30' },
    ];
    const front = reader(buildFront(campaign({ halts, anchors }), [square], '#fff'));
    for (const lat of [50.5, 51.5, 52.5]) {
      expect(front.at([11.98, lat])).toBeGreaterThan(parseDate('1939-09-23').earliest);
      expect(front.at([11.98, lat])).toBeLessThan(parseDate('1939-09-26').earliest);
    }
  });

  it('bends a line around the towns on it, to the side their date says', () => {
    const halts = [
      {
        from: '1939-09-05',
        until: '1939-09-12',
        line: [
          [11.2, 50],
          [11.2, 53],
        ],
      },
    ];
    const anchors = [
      { place: 'A', at: [10.6, 51.5], t: '1939-09-03' },
      { place: 'Early', at: [11.2, 51], t: '1939-09-04' },
      { place: 'Late', at: [11.2, 52], t: '1939-09-13' },
      { place: 'C', at: [13, 51.5], t: '1939-09-17' },
    ];
    const front = reader(buildFront(campaign({ halts, anchors }), [square], '#fff'));
    expect(front.at([11.2, 51])).toBeLessThan(parseDate('1939-09-06').earliest);
    expect(front.at([11.2, 52])).toBeGreaterThan(parseDate('1939-09-11').earliest);
  });

  it('runs through several countries and knows who held a place before', () => {
    const [west, east] = [
      [10, 12],
      [12, 14],
    ].map(
      ([a, b], i): TerritoryRow => ({
        ...square,
        entity: ['west', 'east'][i] as string,
        polygons: [
          [
            (
              [
                [a, 50],
                [b, 50],
                [b, 53],
                [a, 53],
                [a, 50],
              ] as LonLat[]
            ).map(grid),
          ],
        ],
      }),
    ) as [TerritoryRow, TerritoryRow];
    const theatre = { dataset: 'test', entities: ['west', 'east'], at: '1939-09-01' };
    const colors: Record<string, string> = { west: '#111111', east: '#222222' };
    const { meta } = reader(
      buildFront(campaign({ theatre }), [west, east], '#fff', (r) => colors[r.entity] ?? ''),
    );
    expect(meta.places.map((p) => [p.name, p.before])).toEqual([
      ['A', '#111111'],
      ['B', '#222222'],
      ['C', '#222222'],
    ]);
    const [left] = mercator([10, 53]);
    const [right] = mercator([14, 53]);
    expect(meta.bounds[0]).toBeLessThan(left);
    expect(meta.bounds[2]).toBeGreaterThan(right);
  });

  it('knows an advance that wins a country back, and whose hands its places were in', () => {
    const own = { actor: 'state:land', against: ['state:enemy'] };
    const back = reader(buildFront(campaign(own), [square], '#fff', () => '#111111', '#222222'));
    expect(back.meta.regains).toBe(true);
    expect(back.meta.places.map((p) => p.before)).toEqual(['#222222', '#222222', '#222222']);
    expect(back.meta.places[0]?.after).toBe('#111111');
    expect(back.meta.colors).toEqual(['#111111']);

    const attack = reader(buildFront(campaign({}), [square], '#fff', () => '#111111', '#222222'));
    expect(attack.meta.regains).toBe(false);
    expect(attack.meta.places[0]).toMatchObject({ before: '#111111', after: '#fff' });
    expect(attack.meta.colors).toEqual(['#fff']);
  });

  it('gives every country its own colour back, whoever frees it', () => {
    const half = (entity: string, a: number, b: number): TerritoryRow => ({
      ...square,
      entity,
      polygons: [
        [
          (
            [
              [a, 50],
              [b, 50],
              [b, 53],
              [a, 53],
              [a, 50],
            ] as LonLat[]
          ).map(grid),
        ],
      ],
    });
    const theatre = { dataset: 'test', entities: ['west', 'east'], at: '1939-09-01' };
    const colors: Record<string, string> = { west: '#111111', east: '#222222' };
    const { meta } = reader(
      buildFront(
        campaign({ theatre }),
        [half('west', 10, 12), half('east', 12, 14)],
        '#fff',
        (r) => colors[r.entity] ?? '',
        '#333333',
        true,
      ),
    );
    expect(meta.colors).toEqual(['#111111', '#222222']);
    expect(meta.places.map((p) => [p.before, p.after])).toEqual([
      ['#333333', '#111111'],
      ['#333333', '#222222'],
      ['#333333', '#222222'],
    ]);
  });

  it('knows allies who drive an invader out of a country that is not theirs', () => {
    const land = (actor: string, against: string[], t: string, entity = 'land') =>
      campaign({
        actor,
        against,
        theatre: { dataset: 'test', entities: [entity], at: '1939-09-01' },
        origin: [
          {
            t,
            line: [
              [10, 50],
              [10, 53],
            ],
          },
        ],
      });
    const invasion = land('state:invader', ['state:ally'], '1939-09-01');
    const back = land('state:ally', ['state:invader'], '1939-09-02');
    const again = land('state:invader', ['state:ally'], '1939-09-03');
    const elsewhere = land('state:ally', ['state:invader'], '1939-09-02', 'other');
    const all = [again, back, elsewhere, invasion];
    expect(all.map((record) => winsBack(record, all))).toEqual([false, true, false, false]);
  });

  it('takes whoever holds the land when a chapter begins for the occupier', () => {
    const land = (actor: string, against: string, day: string, taken: string, north: number) =>
      campaign({
        actor,
        against: [against],
        theatre: {
          dataset: 'test',
          entities: ['land'],
          at: '1939-09-01',
          bbox: [10, 50, 14, north],
        },
        origin: [
          {
            t: day,
            line: [
              [10, 50],
              [10, 53],
            ],
          },
        ],
        anchors: [11, 12, 13].map((x) => ({ place: `${x}`, at: [x, 51.5], t: taken })),
      });
    // The one who came as an enemy at first is an ally of the country in the next chapter.
    const invasion = land('state:ally', 'state:land', '1939-09-01', '1939-09-05', 53);
    const occupation = land('state:invader', 'state:land', '1939-10-01', '1939-09-20', 52.9);
    const liberation = land('state:ally', 'state:invader', '1939-10-02', '1939-10-08', 52.9);
    const all = [invasion, occupation, liberation];
    expect(all.map((record) => winsBack(record, all))).toEqual([false, false, true]);
  });

  it('leaves no island ahead of the line', () => {
    // From the left, one day per cell; the dip in the middle row would fall on day 1.
    const days = Float64Array.from([0, 1, 2, 3, 4, 0, 1, 2, 1, 4, 0, 1, 2, 3, 4]);
    reachInOrder(days, 5, [0, 5, 10]);
    expect([...days]).toEqual([0, 1, 2, 3, 4, 0, 1, 2, 2, 4, 0, 1, 2, 3, 4]);
  });

  it('knows the side of a line at a sharp corner', () => {
    const spike = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 0, y: 1 },
    ];
    // Straight ahead of the tip, once a little above and once a little below its axis.
    expect(Math.sign(signedDistance({ x: 12, y: 0.5 }, spike))).toBe(
      Math.sign(signedDistance({ x: 12, y: -0.5 }, spike)),
    );
  });
});

describe('the campaigns of 1939 to 1944', () => {
  const read = (file: string) => JSON.parse(readFileSync(path.join(DATASETS_DIR, file), 'utf8'));
  const rows = ['borders-europe-1936', 'borders-pacific-1937', 'borders-africa-1936'].flatMap(
    (dataset) => {
      const borders = read(`${dataset}/borders.geojson`) as GeoJSON.FeatureCollection<
        GeoJSON.MultiPolygon,
        { entity: string; name: { de: string; en: string }; from: string; to: string | null }
      >;
      return borders.features.map(
        ({ properties: p, geometry }): TerritoryRow => ({
          entity: p.entity,
          name: p.name,
          dataset,
          from: parseDate(p.from).earliest,
          to: parseDate(p.to ?? '2000').earliest,
          polygons: (geometry.coordinates as LonLat[][][]).map((p) => p.map((r) => r.map(grid))),
        }),
      );
    },
  );

  /** How many days the front is early or late at each place outside the pockets. */
  const misses = (name: string) => {
    const record = RecordSchema.parse(read(`${name}.json`)) as AtlasRecord;
    const front = reader(buildFront(record, rows, '#fff'));
    const { anchors = [], pockets = [], heldUntil } = record.components.advance ?? {};
    // What falls after the front is over only shows it the way.
    const over = heldUntil ? parseDate(heldUntil).earliest : Number.POSITIVE_INFINITY;
    const free = anchors.filter(
      ({ at, t }) =>
        parseDate(t).earliest < over &&
        pockets.every(
          (p) => Math.hypot((at[0] - p.at[0]) * 69, (at[1] - p.at[1]) * 111) > p.radiusKm,
        ),
    );
    return free.map(({ place, at, t }) => {
      const { earliest, latest } = parseDate(t);
      const arrival = front.at(at);
      return { place, days: Math.max(0, earliest - arrival, arrival - latest) };
    });
  };
  const within = (all: { days: number }[], days: number) =>
    all.filter((m) => m.days < days).length / all.length;

  it.each([
    'ww2-1939/operations/fall-weiss',
    'ww2-1939/operations/soviet-invasion-front',
    'ww2-1940/operations/front-in-the-west-1940',
    'ww2-pacific-1941/operations/front-in-malaya-1941',
    'ww2-pacific-1941/operations/front-in-burma-1942',
    'ww2-pacific-1941/operations/front-on-java-1942',
  ])('%s meets its documented places', { timeout: 60_000 }, (name) => {
    const all = misses(name);
    expect(all.filter((m) => m.days > 1.5)).toEqual([]);
    expect(within(all, 0.5)).toBeGreaterThan(0.85);
  });

  // Half a year and a thousand kilometres on one raster, so single places come out days apart. Where
  // a front hardly moved for months, a few kilometres are weeks.
  it.each([
    ['ww2-east-1941/operations/front-in-the-east-1941', 400, 0.85, 0.95],
    ['ww2-east-1941/operations/soviet-counteroffensive-1941', 40, 0.8, 0.9],
    ['ww2-east-1942/operations/german-offensives-1942', 80, 0.8, 0.9],
    ['ww2-east-1942/operations/soviet-offensives-1942', 50, 0.8, 0.95],
    ['ww2-east-1943/operations/soviet-offensives-in-early-1943', 50, 0.9, 0.95],
    // Neighbouring towns fell weeks apart here, on both sides of a river where the front stood.
    ['ww2-east-1943/operations/german-counterattacks-1943', 15, 0.7, 0.95],
    ['ww2-east-1943/operations/soviet-advance-to-the-dnieper-1943', 150, 0.7, 0.9],
    ['ww2-east-1944/operations/soviet-offensives-in-early-1944', 90, 0.75, 0.93],
    ['ww2-east-1944/operations/soviet-offensive-in-crimea-1944', 12, 0.9, 0.99],
    ['ww2-east-1944/operations/soviet-offensives-from-june-1944', 200, 0.9, 0.98],
    ['ww2-east-1944/operations/soviet-advance-to-iasi-1944', 2, 0.99, 0.99],
    ['ww2-east-1944/operations/soviet-advance-through-romania-1944', 15, 0.95, 0.99],
    ['ww2-east-1944/operations/soviet-advance-into-poland-1944', 15, 0.85, 0.99],
    ['ww2-east-1944/operations/soviet-advance-into-hungary-1944', 40, 0.9, 0.99],
    ['ww2-east-1944/operations/advance-to-belgrade-1944', 6, 0.95, 0.99],
    ['ww2-east-1944/operations/soviet-offensive-in-karelia-1944', 8, 0.95, 0.99],
    ['ww2-west-1944/operations/allied-front-in-the-west-1944', 250, 0.9, 0.98],
    ['ww2-west-1944/operations/german-winter-offensives-1944', 13, 0.99, 0.99],
    ['ww2-west-1944/operations/allied-counterattack-in-the-ardennes', 12, 0.75, 0.99],
    ['ww2-west-1944/operations/american-front-in-germany-1944', 10, 0.8, 0.99],
    ['ww2-italy-1943/operations/allied-front-in-sicily-1943', 60, 0.95, 0.99],
    ['ww2-italy-1943/operations/german-occupation-of-italy-1943', 12, 0.95, 0.99],
    ['ww2-italy-1943/operations/allied-front-in-italy-1943', 50, 0.8, 0.95],
    ['ww2-mediterranean-1944/operations/allied-front-in-italy-1944', 140, 0.78, 0.96],
    ['ww2-mediterranean-1944/operations/liberation-of-greece-1944', 20, 0.95, 0.99],
    ['ww2-mediterranean-1944/operations/liberation-of-albania-1944', 4, 0.99, 0.99],
    ['ww2-mediterranean-1944/operations/advance-along-the-adriatic-1944', 12, 0.75, 0.99],
    ['ww2-italy-1940/operations/british-front-in-libya-1940', 8, 0.8, 0.85],
    ['ww2-spring-1941/operations/axis-front-in-libya-1941', 8, 0.8, 0.85],
    ['ww2-mediterranean-1942/operations/british-front-in-libya-1941', 8, 0.8, 0.85],
    ['ww2-mediterranean-1942/operations/axis-front-in-libya-1942', 8, 0.8, 0.85],
    ['ww2-mediterranean-1942/operations/axis-front-in-egypt-1942', 4, 0.99, 0.99],
    ['ww2-mediterranean-1942/operations/british-front-in-egypt-1942', 4, 0.99, 0.99],
    ['ww2-mediterranean-1942/operations/british-front-in-libya-1942', 8, 0.8, 0.85],
    ['ww2-mediterranean-1942/operations/axis-front-in-tunisia-1942', 8, 0.8, 0.85],
    ['ww2-mediterranean-1942/operations/allied-front-in-tunisia-1943', 8, 0.8, 0.85],
    ['ww2-south-pacific-1942/operations/japanese-front-on-the-huon-gulf-1942', 2, 0.8, 0.85],
    ['ww2-south-pacific-1942/operations/japanese-front-in-papua-1942', 8, 0.8, 0.85],
    ['ww2-south-pacific-1942/operations/allied-front-in-papua-1942', 10, 0.8, 0.85],
    ['ww2-south-pacific-1942/operations/japanese-front-on-guadalcanal-1942', 5, 0.8, 0.85],
    ['ww2-south-pacific-1942/operations/american-front-on-guadalcanal-1942', 9, 0.8, 0.85],
  ])(
    '%s meets nearly all of its documented places',
    { timeout: 60_000 },
    (name, places, oneDay, fourDays) => {
      const all = misses(name);
      expect(all.length).toBeGreaterThan(places);
      expect(within(all, 1)).toBeGreaterThan(oneDay);
      expect(within(all, 4)).toBeGreaterThan(fourDays);
    },
  );
});
