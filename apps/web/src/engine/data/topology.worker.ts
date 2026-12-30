import type { TerritoriesMeta } from '@atlas/format';
import { decodePack, VarintReader } from '@atlas/format/pack';
import earcut from 'earcut';

/**
 * Holds the shared borders of all of history and turns polygons into triangles on
 * demand. Only what is about to be seen is ever triangulated.
 */
export type ToWorker = { type: 'load'; url: string } | { type: 'mesh'; parts: number[] };

export interface LoadedTerritories {
  type: 'loaded';
  meta: TerritoriesMeta;
  partArea: Float32Array;
  /** Mercator 0..1 */
  partPole: Float32Array;
  /** 1 for a small island in the open sea. */
  partAtSea: Uint8Array;
  rowEntity: Uint16Array;
  rowFrom: Int32Array;
  rowTo: Int32Array;
  rowPartStart: Uint32Array;
  rowParts: Uint32Array;
}
export interface MeshBatch {
  type: 'mesh';
  parts: { id: number; positions: Float32Array; indices: Uint32Array }[];
}
export type FromWorker = LoadedTerritories | MeshBatch | { type: 'error'; message: string };

const scope = self as unknown as DedicatedWorkerGlobalScope;

let arcs: Float32Array[] = [];
let parts: Int32Array[][] = [];

/** Longer edges would cut through the globe instead of following its surface. */
const LONGEST_EDGE = 0.011;

scope.onmessage = async ({ data }: MessageEvent<ToWorker>) => {
  try {
    if (data.type === 'load') await load(data.url);
    else mesh(data.parts);
  } catch (error) {
    scope.postMessage({ type: 'error', message: String(error) } satisfies FromWorker);
  }
};

async function load(url: string): Promise<void> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} for ${url}`);
  const pack = decodePack<TerritoriesMeta>(await response.arrayBuffer());
  const { meta } = pack;
  const step = 360 / 2 ** meta.bits;
  const mercatorX = (x: number) => (x * step) / 360;
  const mercatorY = (y: number) => {
    const lat = Math.max(-85.05, Math.min(85.05, y * step - 90));
    return 0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI);
  };

  const arcReader = new VarintReader(pack.block<Uint8Array>('arcs'));
  let [x0, y0] = [0, 0];
  arcs = Array.from({ length: meta.arcs }, () => {
    const n = arcReader.unsigned();
    const points = new Float32Array(n * 2);
    let [x, y] = [x0, y0];
    for (let i = 0; i < n; i++) {
      x += arcReader.signed();
      y += arcReader.signed();
      if (i === 0) [x0, y0] = [x, y];
      points[i * 2] = mercatorX(x);
      points[i * 2 + 1] = mercatorY(y);
    }
    return points;
  });

  const partReader = new VarintReader(pack.block<Uint8Array>('parts'));
  let last = 0;
  parts = Array.from({ length: meta.parts }, () =>
    Array.from({ length: partReader.unsigned() }, () =>
      Int32Array.from({ length: partReader.unsigned() }, () => {
        last += partReader.signed();
        return partReader.unsigned() ? ~last : last;
      }),
    ),
  );

  const rowReader = new VarintReader(pack.block<Uint8Array>('rowParts'));
  const rowPartStart = new Uint32Array(meta.rows + 1);
  const list: number[] = [];
  for (let row = 0; row < meta.rows; row++) {
    let id = 0;
    for (let n = rowReader.unsigned(); n > 0; n--) {
      id += rowReader.unsigned();
      list.push(id);
    }
    rowPartStart[row + 1] = list.length;
  }

  const pole = pack.block<Int32Array>('partPole');
  const message: LoadedTerritories = {
    type: 'loaded',
    meta,
    partArea: pack.block<Float32Array>('partArea').slice(),
    partPole: Float32Array.from(pole, (v, i) => (i % 2 ? mercatorY(v) : mercatorX(v))),
    partAtSea: pack.block<Uint8Array>('partAtSea').slice(),
    rowEntity: pack.block<Uint16Array>('rowEntity').slice(),
    rowFrom: pack.block<Int32Array>('rowFrom').slice(),
    rowTo: pack.block<Int32Array>('rowTo').slice(),
    rowPartStart,
    rowParts: Uint32Array.from(list),
  };
  scope.postMessage(message);
}

function mesh(ids: number[]): void {
  // Small batches let the first shapes appear while the rest is still being cut.
  for (let i = 0; i < ids.length; i += 60) {
    const batch: MeshBatch = { type: 'mesh', parts: ids.slice(i, i + 60).map(triangulate) };
    scope.postMessage(
      batch,
      batch.parts.flatMap((p) => [p.positions.buffer, p.indices.buffer]),
    );
  }
}

function triangulate(id: number): MeshBatch['parts'][number] {
  const flat: number[] = [];
  const holes: number[] = [];
  (parts[id] ?? []).forEach((ring, r) => {
    if (r > 0) holes.push(flat.length / 2);
    for (const ref of ring) {
      const arc = arcs[ref < 0 ? ~ref : ref] as Float32Array;
      const n = arc.length / 2;
      // Arcs overlap in one point; the last one of each is left to its successor.
      for (let k = 0; k < n - 1; k++) {
        const j = ref < 0 ? n - 1 - k : k;
        flat.push(arc[j * 2] ?? 0, arc[j * 2 + 1] ?? 0);
      }
    }
  });
  const triangles = earcut(flat, holes);
  const indices = subdivide(flat, triangles);
  return { id, positions: Float32Array.from(flat), indices: Uint32Array.from(indices) };
}

/** Splits long edges at their middle. Both sides of an edge agree, so no gaps appear. */
function subdivide(flat: number[], triangles: number[]): number[] {
  const out: number[] = [];
  const middles = new Map<number, number>();
  const limit = LONGEST_EDGE ** 2;
  const square = (a: number, b: number) =>
    ((flat[a * 2] ?? 0) - (flat[b * 2] ?? 0)) ** 2 +
    ((flat[a * 2 + 1] ?? 0) - (flat[b * 2 + 1] ?? 0)) ** 2;
  const middle = (a: number, b: number) => {
    const key = Math.min(a, b) * 0x4000000 + Math.max(a, b);
    let m = middles.get(key);
    if (m === undefined) {
      m = flat.length / 2;
      flat.push(
        ((flat[a * 2] ?? 0) + (flat[b * 2] ?? 0)) / 2,
        ((flat[a * 2 + 1] ?? 0) + (flat[b * 2 + 1] ?? 0)) / 2,
      );
      middles.set(key, m);
    }
    return m;
  };
  const stack = triangles;
  while (stack.length > 0) {
    const c = stack.pop() as number;
    const b = stack.pop() as number;
    const a = stack.pop() as number;
    const [ab, bc, ca] = [square(a, b), square(b, c), square(c, a)];
    const longest = Math.max(ab, bc, ca);
    if (longest <= limit) out.push(a, b, c);
    else if (longest === ab) {
      const m = middle(a, b);
      stack.push(a, m, c, m, b, c);
    } else if (longest === bc) {
      const m = middle(b, c);
      stack.push(a, b, m, a, m, c);
    } else {
      const m = middle(c, a);
      stack.push(a, b, m, m, b, c);
    }
  }
  return out;
}
