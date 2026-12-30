import { encodePack, type TerritoriesMeta, VarintWriter } from '@atlas/format';
import { describe, expect, it } from 'vitest';
import { Borders } from './borders.ts';

const BITS = 22;
const grid = ([lon, lat]: [number, number]): [number, number] => [
  Math.round(((lon + 180) * 2 ** BITS) / 360),
  Math.round(((lat + 90) * 2 ** BITS) / 360),
];

/** Two squares side by side. The line between them is stored once and used from both sides. */
function pack(west: { part?: true; people?: true } = {}): ArrayBuffer {
  const lines: [number, number][][] = [
    [
      [10, 10],
      [10, 0],
    ],
    [
      [10, 0],
      [0, 0],
      [0, 10],
      [10, 10],
    ],
    [
      [10, 0],
      [20, 0],
      [20, 10],
      [10, 10],
    ],
  ];
  const arcs = new VarintWriter();
  let [x0, y0] = [0, 0];
  for (const line of lines) {
    arcs.unsigned(line.length);
    let [x, y] = [x0, y0];
    line.map(grid).forEach(([px, py], i) => {
      arcs.signed(px - x);
      arcs.signed(py - y);
      [x, y] = [px, py];
      if (i === 0) [x0, y0] = [px, py];
    });
  }
  const parts = new VarintWriter();
  let last = 0;
  for (const ring of [
    [0, 1],
    [~0, 2],
  ]) {
    parts.unsigned(1);
    parts.unsigned(ring.length);
    for (const ref of ring) {
      const arc = ref < 0 ? ~ref : ref;
      parts.signed(arc - last);
      parts.unsigned(ref < 0 ? 1 : 0);
      last = arc;
    }
  }
  const rows = new VarintWriter();
  for (const ids of [[0], [1], [0, 1]]) {
    rows.unsigned(ids.length);
    ids.forEach((id, i) => {
      rows.unsigned(id - (ids[i - 1] ?? 0));
    });
  }
  const entity = (key: string) => ({
    key,
    name: { de: key, en: key },
    color: '#c96f5b',
    dataset: 'd',
    priority: 0,
  });
  const meta: TerritoriesMeta = {
    bits: BITS,
    arcs: 3,
    parts: 2,
    rows: 3,
    entities: [{ ...entity('west'), ...west }, entity('east')],
  };
  return encodePack(meta, {
    arcs: arcs.finish(),
    parts: parts.finish(),
    rowParts: rows.finish(),
    partArea: Float32Array.of(100, 200),
    partPole: Int32Array.from([...grid([5, 5]), ...grid([15, 5])]),
    partAtSea: Uint8Array.of(0, 1),
    rowEntity: Uint16Array.of(0, 1, 1),
    rowFrom: Int32Array.of(0, 0, 100),
    rowTo: Int32Array.of(100, 100, 200),
  }).buffer as ArrayBuffer;
}

describe('borders', () => {
  const borders = new Borders(pack());

  it('knows which land is an island in the open sea', () => {
    expect([0, 1].map((part) => borders.atSea(part))).toEqual([false, true]);
  });

  it('knows who held what at a moment, the largest first', () => {
    expect(borders.at(50).map((h) => [h.entity.key, h.area])).toEqual([
      ['east', 200],
      ['west', 100],
    ]);
    // The end is exclusive: on day 100 the east has taken everything.
    expect(borders.at(100).map((h) => [h.entity.key, h.area])).toEqual([['east', 300]]);
    expect(borders.at(200)).toEqual([]);
  });

  it('leaves out the parts of a divided state and the land of peoples', () => {
    for (const west of [{ part: true }, { people: true }] as const) {
      const states = new Borders(pack(west));
      expect(states.at(50).map((h) => h.entity.key)).toEqual(['east']);
    }
  });

  it('builds closed shapes, also from a border that runs backwards', () => {
    const [east, west] = borders.at(50);
    if (!east || !west) throw new Error('both should be there');
    expect(borders.shape(west)).toEqual([
      [
        [
          [10, 10],
          [10, 0],
          [0, 0],
          [0, 10],
          [10, 10],
        ],
      ],
    ]);
    const ring = borders.shape(east)[0]?.[0] ?? [];
    expect(ring[0]).toEqual([10, 0]);
    expect(ring[1]).toEqual([10, 10]);
  });

  it('finds the place for a name', () => {
    const [lon, lat] = borders.pole(1);
    expect(lon).toBeCloseTo(15, 3);
    expect(lat).toBeCloseTo(5, 3);
  });
});
