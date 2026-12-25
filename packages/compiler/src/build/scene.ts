import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parseDate, parseSpan } from '@atlas/chronology';
import { GROUND, GroundProperties, Scene, type SceneFile } from '@atlas/format';
import type { LoadedRecord } from '../load.ts';
import { DATASETS_DIR } from '../paths.ts';
import { inside } from './voyage.ts';

/** Puts a scene and the ground it is played on into one file. */
export async function buildScene({ record, dataset }: LoadedRecord): Promise<SceneFile> {
  const scene = Scene.parse(record.components['x-scene']);
  const { start, end } = parseSpan(scene.time);
  const text = await readFile(
    await inside(path.join(DATASETS_DIR, dataset.id), scene.ground),
    'utf8',
  );
  const { features } = JSON.parse(text) as SceneFile['ground'];
  return {
    record: record.id,
    start: start.earliest,
    end: end?.latest ?? start.latest,
    scene,
    ground: {
      type: 'FeatureCollection',
      features: features
        .map((feature) => {
          const { what, from, leaves, to } = GroundProperties.parse(feature.properties);
          const day = (date: string | undefined) => (date ? parseDate(date).earliest : null);
          return {
            ...feature,
            properties: { what, from: day(from), leaves: day(leaves), to: day(to) },
          };
        })
        .sort((a, b) => GROUND.indexOf(a.properties.what) - GROUND.indexOf(b.properties.what)),
    },
  };
}
