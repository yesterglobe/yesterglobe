import { readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { parseSpan } from '@atlas/chronology';
import { SitePictures, Sky, Voyage, type VoyageFile } from '@atlas/format';
import type { LoadedRecord } from '../load.ts';
import { DATASETS_DIR } from '../paths.ts';
import { chart, kilometres } from '../voyage/path.ts';
import { EARTH_SPIN, Heavens } from '../voyage/sky.ts';
import { compass, direction, type Frame, mul, unit } from '../voyage/vector.ts';

const SECONDS = 86_400;
const flat = (frame: Frame) => frame.flat().map((x) => Number(x.toFixed(9)));

/** Works out where everything was, so that the browser only has to look it up. */
export async function buildVoyage(
  { record, dataset }: LoadedRecord,
  publish: (file: string) => Promise<string>,
): Promise<VoyageFile> {
  const { crafts, ...voyage } = Voyage.parse(record.components['x-voyage']);
  const own = (name: string) => inside(path.join(DATASETS_DIR, dataset.id), name);
  const json = async (name: string) =>
    JSON.parse(await readFile(await own(name), 'utf8')) as unknown;
  const sky = Sky.parse(await json(voyage.sky));
  const heavens = new Heavens(sky);
  const zero = Date.parse(voyage.zero) / 1000;
  const from = Date.parse(sky.from) / 1000;
  const radius = kilometres(voyage.site.radius);
  const up = direction(...voyage.site.at);
  const { start, end } = parseSpan(voyage.time);

  const site = SitePictures.parse(await json(voyage.pictures.site));
  const picture = async (file: string) => publish(await own(file));
  const beside = path.dirname(voyage.pictures.site);
  const { coast } = voyage.pictures;
  return {
    record: record.id,
    start: start.earliest,
    end: end?.latest ?? start.latest,
    // Days since the beginning of 1970, as every date of the atlas.
    zero: zero / SECONDS,
    voyage,
    crafts: crafts.map(({ id, name, crew, forms }) => ({
      id,
      name,
      crew,
      forms,
      legs: chart({ ...voyage, crafts }, heavens, id).legs,
    })),
    radius,
    site: { p: mul(up, radius), ...compass(up, [0, 0, 1]) },
    sky: {
      from: from - zero,
      step: sky.step,
      moon: sky.rows.map((row) => row.moon),
      sun: sky.rows.map((row) => row.sun),
      axes: sky.rows.map((_, i) => flat(heavens.moonFrame(from + i * sky.step))),
    },
    earth: { axes: flat(heavens.earthFrame(zero)), spin: EARTH_SPIN },
    pictures: {
      earth: await picture(voyage.pictures.earth),
      moon: await picture(voyage.pictures.moon),
      relief: await picture(voyage.pictures.relief),
      ...(coast ? { coast: await shore(coast, picture) } : {}),
      site: await Promise.all(
        site.map(async ({ file, half }) => ({ url: await picture(path.join(beside, file)), half })),
      ),
    },
  };
}

/** Whatever is built gets public, so a link to a file somewhere else is not followed. */
export async function inside(folder: string, name: string): Promise<string> {
  const [home, file] = await Promise.all([realpath(folder), realpath(path.join(folder, name))]);
  if (!file.startsWith(home + path.sep)) throw new Error(`${name} leads out of its dataset`);
  return file;
}

async function shore(
  { file, at, half }: NonNullable<Voyage['pictures']['coast']>,
  picture: (file: string) => Promise<string>,
) {
  const up = unit(Heavens.place('earth', at, 0, { radius: 0 }));
  const { east, north } = compass(up, [0, 0, 1]);
  return { url: await picture(file), half, axes: [up, east, north] };
}
