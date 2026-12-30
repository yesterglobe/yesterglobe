import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fromGregorian, type Instant, parseDate, parseSpan, toJulian } from '@atlas/chronology';
import {
  Finds,
  FireBuildings,
  GROUND,
  type Ground,
  GroundProperties,
  OutbreakHouses,
  OutbreakStreets,
  Scene,
  type SceneFile,
  TownBuildings,
} from '@atlas/format';
import { bury } from '../eruption/index.ts';
import { kindle } from '../fire/index.ts';
import type { LoadedRecord } from '../load.ts';
import { daily, seizures } from '../outbreak/days.ts';
import { type Street, waysToWells } from '../outbreak/ways.ts';
import { DATASETS_DIR } from '../paths.ts';
import { inside } from './voyage.ts';

type Feature = SceneFile['ground']['features'][number];

/** Puts a scene and the ground it is played on into one file. */
export async function buildScene({ record, dataset }: LoadedRecord): Promise<SceneFile> {
  const scene = Scene.parse(record.components['x-scene']);
  const { start, end } = parseSpan(scene.time);
  const json = async (name: string) =>
    JSON.parse(
      await readFile(await inside(path.join(DATASETS_DIR, dataset.id), name), 'utf8'),
    ) as unknown;
  const { features } = (await json(scene.ground)) as {
    features: (Omit<Feature, 'properties'> & { properties: unknown })[];
  };
  const ground = features.map((feature) => ({
    ...feature,
    properties: GroundProperties.parse(feature.properties),
  }));
  const file: SceneFile = {
    record: record.id,
    start: start.earliest,
    end: end?.latest ?? start.latest,
    scene,
    ground: {
      type: 'FeatureCollection',
      features: ground
        .map(({ properties: { from, leaves, to, ...rest }, ...feature }) => {
          const day = (date: string | undefined) => (date ? parseDate(date).earliest : null);
          return {
            ...feature,
            properties: { ...rest, from: day(from), leaves: day(leaves), to: day(to) },
          } as Feature;
        })
        .sort((a, b) => GROUND.indexOf(a.properties.what) - GROUND.indexOf(b.properties.what)),
    },
  };
  const calendar = typeof scene.time === 'string' ? undefined : scene.time.calendar;
  if (scene.clock || calendar === 'julian') {
    const { minutes, name } = scene.clock ?? { minutes: 60, name: { de: 'MEZ', en: 'CET' } };
    file.clock = { minutes, name, days: calendar === 'julian' ? daysAhead(file.start) : 0 };
  }
  const { outbreak, fire, eruption } = scene;
  if (fire) {
    const buildings = FireBuildings.parse(await json(fire.buildings));
    file.fire = kindle(fire, buildings, file.ground.features, file.start, calendar);
  }
  if (eruption)
    file.eruption = bury(
      eruption,
      TownBuildings.parse(await json(eruption.buildings)),
      Finds.parse(await json(eruption.finds)),
      file.ground.features,
      file.start,
      calendar,
    );
  if (!outbreak) return file;
  const houses = OutbreakHouses.parse(await json(outbreak.houses));
  const table = OutbreakStreets.parse(await json(outbreak.streets));
  for (const { street, dead, seized } of houses)
    if (seized.reduce((sum, { people }) => sum + people, 0) > dead)
      throw new Error(`${outbreak.houses}: more fell ill than died in a house of ${street}`);
  file.outbreak = {
    houses: seizures(houses, table),
    days: daily(table),
    streets: Object.fromEntries(
      Object.entries(table.streets).map(([name, { people, dead, seized }]) => {
        const listed = Object.values(seized).reduce((sum, n) => sum + n, 0);
        return [name, { people: people ?? null, dead, listed }];
      }),
    ),
    ways: waysToWells(
      ground.flatMap(streetsOf),
      outbreak.wells.map(({ at }) => at),
    ),
  };
  return file;
}

/** Days by which the old calendar was ahead of ours. It was behind, so the number is negative. */
function daysAhead(t: Instant): number {
  const { year, month, day } = toJulian(t);
  return fromGregorian(year, month, day) - Math.floor(t);
}

/** Without a width nobody can say that a street is one to walk along. */
function streetsOf({
  properties,
  geometry,
}: Pick<Feature, 'geometry'> & { properties: Ground }): Street[] {
  const { what, width } = properties;
  if (what !== 'street' || width === undefined || geometry.type !== 'MultiLineString') return [];
  return geometry.coordinates.map((line) => ({ line, width }));
}
