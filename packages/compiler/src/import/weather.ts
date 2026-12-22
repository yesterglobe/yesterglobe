import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fromGregorian, parseSpan, toGregorian } from '@atlas/chronology';
import { DatasetSchema, encodePack, type WeatherMeta } from '@atlas/format';
import { request } from '../net.ts';
import { DATASETS_DIR } from '../paths.ts';

const BASE = 'https://psl.noaa.gov/thredds/dodsC/Datasets/20thC_ReanV3/Dailies';
const LAT = 181;
const LON = 360;

/**
 * Cuts a few weeks of daily fields out of the NOAA-CIRES-DOE 20th Century
 * Reanalysis v3. The scope of the dataset says which days, and only those are
 * transferred (OPeNDAP). They have to lie within one year.
 *
 * Blocks, all with rows from north to south and longitudes from 180° W:
 *   u, v    i8  wind at 10 m, every second degree
 *   cloud   u8  total cloud cover, 0..255
 *   rain    u8  precipitation per day in mm, square root scale, 255 = 65 mm
 */
export async function importWeather(dataset: string): Promise<string> {
  const { scope } = DatasetSchema.parse(
    JSON.parse(await readFile(path.join(DATASETS_DIR, dataset, 'dataset.json'), 'utf8')),
  );
  const span = parseSpan(scope.time);
  if (!span.end) throw new Error(`${dataset}: the scope needs an end`);
  const start = span.start.earliest;
  const days = span.end.latest - start;
  const { year } = toGregorian(start);
  const first = start - fromGregorian(year);

  const [u, v, cloud, rain] = await Promise.all([
    field(`10mSI/uwnd.10m.${year}.nc`, 'uwnd', first, days),
    field(`10mSI/vwnd.10m.${year}.nc`, 'vwnd', first, days),
    field(`miscSI/tcdc.eatm.${year}.nc`, 'tcdc', first, days),
    field(`accumsSI/apcp.${year}.nc`, 'apcp', first, days),
  ]);

  const windScale = 0.25;
  const wind = (source: Float32Array) =>
    resample(source, days, 2, Int8Array, (ms) => clamp(ms / windScale, -127, 127));
  const meta: WeatherMeta = { start, days, width: LON, height: LAT, windScale };
  const pack = encodePack(meta, {
    u: wind(u),
    v: wind(v),
    cloud: resample(cloud, days, 1, Uint8Array, (percent) => clamp(percent * 2.55, 0, 255)),
    rain: resample(rain, days, 2, Uint8Array, (mm) =>
      clamp(Math.sqrt(Math.max(0, mm)) * 31.6, 0, 255),
    ),
  });
  await writeFile(path.join(DATASETS_DIR, dataset, 'weather.apk'), pack);
  return `${days} days, ${(pack.byteLength / 1e6).toFixed(1)} MB`;
}

async function field(
  file: string,
  variable: string,
  first: number,
  days: number,
): Promise<Float32Array> {
  const range = `[${first}:1:${first + days - 1}][0:1:${LAT - 1}][0:1:${LON - 1}]`;
  const url = `${BASE}/${file}.dods?${encodeURIComponent(`${variable}.${variable}${range}`)}`;
  const bytes = new Uint8Array(await (await request(url)).arrayBuffer());
  // DAP2: a text header up to "Data:\n", then the length twice, then big-endian floats.
  const marker = 'Data:\n';
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 4096));
  const offset = head.indexOf(marker) + marker.length;
  const view = new DataView(bytes.buffer, offset);
  const length = view.getUint32(0);
  if (length !== days * LAT * LON)
    throw new Error(`${file}: expected ${days * LAT * LON} values, got ${length}`);
  const values = new Float32Array(length);
  for (let i = 0; i < length; i++) values[i] = view.getFloat32(8 + i * 4);
  return values;
}

/** Turns 0..359° E into 180° W..179° E and keeps every `step`-th row and column. */
function resample<T extends Int8Array | Uint8Array>(
  source: Float32Array,
  days: number,
  step: number,
  Type: new (length: number) => T,
  encode: (value: number) => number,
): T {
  const width = LON / step;
  const height = Math.floor((LAT - 1) / step) + 1;
  const out = new Type(days * width * height);
  for (let d = 0; d < days; d++) {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const lon = (x * step + LON / 2) % LON;
        const value = source[(d * LAT + y * step) * LON + lon] ?? 0;
        out[(d * height + y) * width + x] = Math.round(encode(value));
      }
    }
  }
  return out;
}

const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n));
