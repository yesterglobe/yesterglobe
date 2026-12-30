import { readFileSync } from 'node:fs';
import type { Instant } from '@atlas/chronology';
import {
  type AssetInfo,
  decodePack,
  type LonLat,
  type TerritoriesMeta,
  VarintReader,
} from '@atlas/format';
import type { AtlasStore } from './port.ts';

export type Entity = TerritoriesMeta['entities'][number];

/** What one state held at one moment. */
export interface Holding {
  entity: Entity;
  /** How long exactly this territory lasted. The end is exclusive. */
  from: Instant;
  to: Instant;
  /** Square kilometres, measured on simplified borders. */
  area: number;
  parts: number[];
}

/**
 * The borders of all times, read from the same file the browser gets. Whoever wants the world
 * of one day as shapes, for a printed map or for another program, asks here.
 */
export class Borders {
  readonly #entities: Entity[];
  readonly #arcs: Float64Array[];
  /** By part and ring: which arcs, and `~arc` where one runs backwards. */
  readonly #parts: Int32Array[][];
  readonly #areas: Float32Array;
  readonly #poles: Int32Array;
  readonly #atSea: Uint8Array;
  readonly #rows: { entity: number; from: Instant; to: Instant; parts: number[] }[];
  readonly #step: number;

  constructor(bytes: ArrayBuffer) {
    const pack = decodePack<TerritoriesMeta>(bytes);
    const { meta } = pack;
    this.#entities = meta.entities;
    this.#step = 360 / 2 ** meta.bits;

    const arcs = new VarintReader(pack.block<Uint8Array>('arcs'));
    let [x0, y0] = [0, 0];
    this.#arcs = Array.from({ length: meta.arcs }, () => {
      const n = arcs.unsigned();
      const points = new Float64Array(n * 2);
      let [x, y] = [x0, y0];
      for (let i = 0; i < n; i++) {
        x += arcs.signed();
        y += arcs.signed();
        if (i === 0) [x0, y0] = [x, y];
        points[i * 2] = x * this.#step - 180;
        points[i * 2 + 1] = y * this.#step - 90;
      }
      return points;
    });

    const parts = new VarintReader(pack.block<Uint8Array>('parts'));
    let last = 0;
    this.#parts = Array.from({ length: meta.parts }, () =>
      Array.from({ length: parts.unsigned() }, () =>
        Int32Array.from({ length: parts.unsigned() }, () => {
          last += parts.signed();
          return parts.unsigned() ? ~last : last;
        }),
      ),
    );

    const lists = new VarintReader(pack.block<Uint8Array>('rowParts'));
    const [entity, from, to] = [
      pack.block<Uint16Array>('rowEntity'),
      pack.block<Int32Array>('rowFrom'),
      pack.block<Int32Array>('rowTo'),
    ];
    this.#rows = Array.from({ length: meta.rows }, (_, row) => {
      let id = 0;
      const ids = Array.from({ length: lists.unsigned() }, () => {
        id += lists.unsigned();
        return id;
      });
      return { entity: entity[row] ?? 0, from: from[row] ?? 0, to: to[row] ?? 0, parts: ids };
    });
    this.#areas = pack.block<Float32Array>('partArea');
    this.#poles = pack.block<Int32Array>('partPole');
    this.#atSea = pack.block<Uint8Array>('partAtSea');
  }

  /** Every state that held land at this moment, the largest first, without its parts. */
  at(t: Instant): Holding[] {
    const held: Holding[] = [];
    for (const row of this.#rows) {
      // First what rules out most of them: there are thousands, and a page asks for many days.
      if (t < row.from || t >= row.to) continue;
      const entity = this.#entities[row.entity];
      if (!entity || entity.part || entity.people) continue;
      const area = row.parts.reduce((sum, part) => sum + (this.#areas[part] ?? 0), 0);
      held.push({ entity, from: row.from, to: row.to, area, parts: row.parts });
    }
    return held.sort((a, b) => b.area - a.area);
  }

  /** The arcs a part is made of, ring by ring. */
  rings(part: number): readonly Int32Array[] {
    return this.#parts[part] ?? [];
  }

  /** Longitude and latitude in turn. Shared by everyone who has this border. */
  arc(ref: number): Float64Array {
    return this.#arcs[ref < 0 ? ~ref : ref] ?? new Float64Array();
  }

  /** The point farthest from all borders, where a name fits best. */
  pole(part: number): LonLat {
    const [x = 0, y = 0] = [this.#poles[part * 2], this.#poles[part * 2 + 1]];
    return [x * this.#step - 180, y * this.#step - 90];
  }

  area(part: number): number {
    return this.#areas[part] ?? 0;
  }

  /** Whether this is a small island with nothing but water around it. */
  atSea(part: number): boolean {
    return this.#atSea[part] === 1;
  }

  /** Polygons with their holes, as GeoJSON has them in a MultiPolygon. */
  shape({ parts }: Holding): LonLat[][][] {
    return parts.map((part) => this.rings(part).map((refs) => this.#ring(refs)));
  }

  #ring(refs: Int32Array): LonLat[] {
    const ring: LonLat[] = [];
    for (const ref of refs) {
      const points = this.arc(ref);
      const n = points.length / 2;
      // Each arc starts where the one before it ended.
      for (let i = ring.length === 0 ? 0 : 1; i < n; i++) {
        const at = ref < 0 ? n - 1 - i : i;
        ring.push([round(points[at * 2] ?? 0), round(points[at * 2 + 1] ?? 0)]);
      }
    }
    return ring;
  }
}

/** Four digits are about ten metres, finer than any of these borders is known. */
const round = (degrees: number) => Math.round(degrees * 1e4) / 1e4;

export function openBorders(store: AtlasStore): Borders | null {
  const info = store.manifest().assets.find((a: AssetInfo) => a.type === 'territories');
  const asset = info && store.asset(info.url.split('/').at(-1) ?? '');
  if (!asset) return null;
  const { buffer, byteOffset, byteLength } = readFileSync(asset.file);
  return new Borders(buffer.slice(byteOffset, byteOffset + byteLength) as ArrayBuffer);
}
