import type { Instant } from '@atlas/chronology';
import type { TerritoriesMeta } from '@atlas/format';
import { fromMercator } from '../gl.ts';
import type { FromWorker, LoadedTerritories, MeshBatch, ToWorker } from './topology.worker.ts';

export type Entity = TerritoriesMeta['entities'][number];

export interface ActiveRow {
  row: number;
  entity: Entity;
  entityIndex: number;
  parts: Uint32Array;
  area: number;
  /** Where to write the name: the innermost points of the largest parts, as mercator x, y and km². */
  labels: [number, number, number][];
  /** All its land in the same form, if that is nothing but small islands in the open sea. */
  isles: [number, number, number][];
}

/** Answers one question fast: who held what at a given moment? */
export class TerritoryModel {
  #data: LoadedTerritories;
  #worker: Worker;
  #boundaries: Int32Array;
  #requested = new Set<number>();
  onMesh: (batch: MeshBatch) => void = () => {};

  static async load(url: string): Promise<TerritoryModel> {
    const worker = new Worker(new URL('./topology.worker.ts', import.meta.url), { type: 'module' });
    return new Promise((resolve, reject) => {
      worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
        if (data.type === 'loaded') resolve(new TerritoryModel(data, worker));
        else if (data.type === 'error') reject(new Error(data.message));
      };
      worker.onerror = (event) => reject(new Error(event.message));
      worker.postMessage({ type: 'load', url } satisfies ToWorker);
    });
  }

  private constructor(data: LoadedTerritories, worker: Worker) {
    this.#data = data;
    this.#worker = worker;
    this.#boundaries = Int32Array.from(new Set([...data.rowFrom, ...data.rowTo])).sort();
    worker.onmessage = ({ data: message }: MessageEvent<FromWorker>) => {
      if (message.type === 'mesh') this.onMesh(message);
      else if (message.type === 'error') console.error(message.message);
    };
  }

  get entities(): Entity[] {
    return this.#data.meta.entities;
  }
  get partCount(): number {
    return this.#data.meta.parts;
  }

  /** Small islands in the open sea: mercator x and y, number of the part, width of the island. */
  islands(): Float32Array {
    const { partArea, partPole, partAtSea } = this.#data;
    const out: number[] = [];
    partAtSea.forEach((atSea, p) => {
      if (!atSea) return;
      const [x = 0, y = 0] = [partPole[p * 2], partPole[p * 2 + 1]];
      const narrow = Math.cos((fromMercator(x, y)[1] * Math.PI) / 180);
      out.push(x, y, p, Math.sqrt(partArea[p] ?? 0) / (40_075 * narrow));
    });
    return Float32Array.from(out);
  }

  /** Between two values of this number nothing changes on the map. */
  epoch(time: Instant): number {
    const b = this.#boundaries;
    let [low, high] = [0, b.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((b[middle] ?? 0) <= time) low = middle + 1;
      else high = middle;
    }
    return low;
  }

  /** Largest first, so that enclaves and dependent territories are drawn on top; precise data last. */
  active(time: Instant): ActiveRow[] {
    const { rowFrom, rowTo, rowEntity, rowPartStart, rowParts, meta } = this.#data;
    const { partArea, partPole, partAtSea } = this.#data;
    const out: ActiveRow[] = [];
    for (let row = 0; row < meta.rows; row++) {
      if ((rowFrom[row] ?? 0) > time || (rowTo[row] ?? 0) <= time) continue;
      const parts = rowParts.subarray(rowPartStart[row], rowPartStart[row + 1]);
      let area = 0;
      let largest = 0;
      for (const p of parts) {
        area += partArea[p] ?? 0;
        largest = Math.max(largest, partArea[p] ?? 0);
      }
      const places = [...parts].map((p): [number, number, number] => [
        partPole[p * 2] ?? 0,
        partPole[p * 2 + 1] ?? 0,
        partArea[p] ?? 0,
      ]);
      const labels = places
        .filter(([, , size]) => size >= largest * 0.22)
        .sort((a, b) => b[2] - a[2])
        .slice(0, 4);
      const entityIndex = rowEntity[row] ?? 0;
      out.push({
        row,
        entityIndex,
        entity: meta.entities[entityIndex] as Entity,
        parts,
        area,
        labels,
        isles: parts.every((p) => partAtSea[p]) ? places : [],
      });
    }
    return out.sort((a, b) => a.entity.priority - b.entity.priority || b.area - a.area);
  }

  /** Asks for the shapes needed between two moments, once each. */
  prepare(from: Instant, to: Instant): void {
    const { rowFrom, rowTo, rowPartStart, rowParts, meta } = this.#data;
    const missing: number[] = [];
    for (let row = 0; row < meta.rows; row++) {
      if ((rowFrom[row] ?? 0) > to || (rowTo[row] ?? 0) <= from) continue;
      for (const p of rowParts.subarray(rowPartStart[row], rowPartStart[row + 1])) {
        if (this.#requested.has(p)) continue;
        this.#requested.add(p);
        missing.push(p);
      }
    }
    if (missing.length > 0)
      this.#worker.postMessage({ type: 'mesh', parts: missing } satisfies ToWorker);
  }

  /** The parts of some states at one moment, e.g. the theatre of a campaign. */
  partsOf(entities: string[], dataset: string, time: Instant): Uint32Array {
    const rows = this.active(time).filter(
      (r) => !r.entity.part && entities.includes(r.entity.key) && r.entity.dataset === dataset,
    );
    return Uint32Array.from(rows.flatMap((r) => [...r.parts]));
  }
}
