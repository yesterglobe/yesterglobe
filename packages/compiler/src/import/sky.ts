import { readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Sky, Voyage } from '@atlas/format';
import { inside } from '../build/voyage.ts';
import { loadAtlas } from '../load.ts';
import { request } from '../net.ts';
import { DATASETS_DIR } from '../paths.ts';

const HORIZONS = 'https://ssd.jpl.nasa.gov/api/horizons.api';
const HOUR = 3_600_000;
/** Hours between two rows. The Moon moves on a curve that a calculation follows in between. */
const STEP = 3;

/** Asks the Jet Propulsion Laboratory where Moon and Sun stood during a voyage. */
export async function importSky(dataset: string): Promise<string> {
  const { records } = await loadAtlas();
  const found = records.find(
    (r) => r.dataset.id === dataset && r.record.components['x-voyage'] !== undefined,
  );
  if (!found) throw new Error(`${dataset} has no record with a voyage`);
  const voyage = Voyage.parse(found.record.components['x-voyage']);
  const zero = Date.parse(voyage.zero);
  const last = Math.max(
    ...voyage.crafts.flatMap(({ path: way }) => way.map(({ t }) => Number(t.split(':')[0]) + 1)),
  );
  const from = new Date(Math.floor(zero / (STEP * HOUR)) * STEP * HOUR - STEP * HOUR);
  const rows = Math.ceil(last / STEP) + 4;
  const to = new Date(from.getTime() + (rows - 1) * STEP * HOUR);

  const ask = async (command: string, more: Record<string, string>) => {
    const text = (date: Date) => `'${date.toISOString().slice(0, 16).replace('T', ' ')}'`;
    const query = new URLSearchParams({
      format: 'text',
      OBJ_DATA: 'NO',
      MAKE_EPHEM: 'YES',
      CSV_FORMAT: 'YES',
      CENTER: "'500@399'",
      COMMAND: `'${command}'`,
      START_TIME: text(from),
      STOP_TIME: text(to),
      STEP_SIZE: `'${STEP}h'`,
      ...more,
    });
    return table(await (await request(`${HORIZONS}?${query}`)).text());
  };
  const vectors = {
    EPHEM_TYPE: 'VECTORS',
    REF_PLANE: 'FRAME',
    OUT_UNITS: 'KM-S',
    TIME_TYPE: 'UT',
    VEC_TABLE: '2',
  };
  const moon = await ask('301', vectors);
  const sun = await ask('10', vectors);
  const faces = await ask('301', {
    EPHEM_TYPE: 'OBSERVER',
    QUANTITIES: "'14,15'",
    EXTRA_PREC: 'YES',
  });
  const sky = Sky.parse({
    from: from.toISOString(),
    step: STEP * 3600,
    rows: moon.map((row, i) => ({
      moon: row.slice(0, 6).map((x, k) => Number(x.toFixed(k < 3 ? 3 : 8))),
      sun: (sun[i] ?? []).slice(0, 3).map(Math.round),
      faces: (faces[i] ?? []).slice(0, 4),
    })),
  });
  const folder = await inside(DATASETS_DIR, path.join(dataset, path.dirname(voyage.sky)));
  const file = path.join(folder, path.basename(voyage.sky));
  // Gone first, so that a link in its place is replaced and not written through.
  await rm(file, { force: true });
  await writeFile(file, layout(sky));
  const { size } = await readFile(file).then((bytes) => ({ size: bytes.byteLength }));
  return `${sky.rows.length} rows from ${sky.from}, ${(size / 1024).toFixed(0)} KB`;
}

/** The numbers of an answer: all columns behind the date that hold one. */
export function table(answer: string): number[][] {
  const [, body] = answer.split('$$SOE');
  if (!body) throw new Error(answer.slice(0, 400));
  return (body.split('$$EOE')[0] ?? '')
    .trim()
    .split('\n')
    .map((line) =>
      line
        .split(',')
        .slice(1)
        .map((cell) => cell.trim())
        .filter((cell) => /^-?\d+(?:\.\d+)?(?:E[+-]\d+)?$/.test(cell))
        .map(Number),
    );
}

/** One row per line, so that a change can be read. */
function layout({ from, step, rows }: Sky): string {
  const lines = rows.map((row) => `    ${JSON.stringify(row)}`).join(',\n');
  return `{\n  "from": "${from}",\n  "step": ${step},\n  "rows": [\n${lines}\n  ]\n}\n`;
}
