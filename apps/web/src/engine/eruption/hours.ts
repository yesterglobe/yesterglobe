import type { EruptionFile } from '@atlas/format';

/** Minutes that a cloud needs to cross the town. It was fast enough to do it in one or two. */
export const CROSSING = 2;
/** Minutes in which its ash settles. */
const SETTLES = 12;

/** How deep each layer lies at a minute, in metres, from below to above. */
export function depthsAt({ layers }: Pick<EruptionFile, 'layers'>, minute: number): number[] {
  return layers.map(({ from, to, depth }) =>
    to > from ? depth * clamp((minute - from) / (to - from)) : minute >= from ? depth : 0,
  );
}

/** How deep the town is buried at a minute, in metres. */
export const depthAt = (file: Pick<EruptionFile, 'layers'>, minute: number): number =>
  depthsAt(file, minute).reduce((sum, d) => sum + d, 0);

/** The minute after which nothing fell on the town any more. */
export const endOf = ({ layers }: Pick<EruptionFile, 'layers'>): number =>
  Math.max(...layers.map(({ to }) => to));

/** How high the cloud stands above the mountain at a minute, in kilometres. 0 before it rises. */
export function columnAt({ column }: Pick<EruptionFile, 'column'>, minute: number): number {
  const next = column.findIndex((point) => point.minute > minute);
  if (next === 0) return 0;
  const a = column[(next < 0 ? column.length : next) - 1];
  const b = column[next];
  if (!a) return 0;
  if (!b) return a.km;
  return a.km + ((b.km - a.km) * (minute - a.minute)) / (b.minute - a.minute);
}

/** What is left above the bay once the column has fallen in: how high it hangs, and how much of it. */
export function pallAt(
  { column }: Pick<EruptionFile, 'column'>,
  minute: number,
): { km: number; left: number } {
  const last = column.at(-1);
  const highest = column.findLast(({ km }) => km > 0);
  const km = columnAt({ column }, minute);
  if (!last || !highest || minute <= highest.minute) return { km, left: 1 };
  return { km: highest.km, left: 1 - clamp((minute - highest.minute) / LIFTS) };
}
/** Minutes until the sky is clear again. In the afternoon the sun shone, pale as in an eclipse. */
const LIFTS = 540;

/**
 * How dark the day is around the bay, from 0 to 1. The cloud sinks to the ground when the column has
 * fallen in, and it is blackest when it comes to the last place. No source says for how long.
 */
export function gloomAt(
  { column, reached }: Pick<EruptionFile, 'column' | 'reached'>,
  minute: number,
): number {
  const from = column.findLast(({ km }) => km > 0)?.minute;
  const black = Math.max(...reached.map((place) => place.minute));
  if (from === undefined || !(black > from)) return 0;
  const thins = black + STAYS;
  const comes = clamp((minute - from) / (black - from));
  return comes * (1 - clamp((minute - thins) / (from + LIFTS - thins)));
}
const STAYS = 90;

export interface Cloud {
  /** Metres uphill from the middle of the town to which it has come. */
  front: number;
  /** From 0 to 1. */
  dense: number;
}

/** The hot cloud that is in the town or at its walls at a minute, if there is one. */
export function cloudAt(
  { currents }: Pick<EruptionFile, 'currents'>,
  minute: number,
): Cloud | null {
  for (const { minute: from, minutes, stopped } of currents) {
    const age = minute - from + CROSSING / 2;
    if (age < 0 || age > minutes + SETTLES) continue;
    const way = AWAY * (1 - 2 * Math.min(1, age / CROSSING));
    return {
      front: stopped === null ? way : Math.max(stopped, way),
      dense: 1 - clamp((age - minutes) / SETTLES),
    };
  }
  return null;
}
/** Metres from the middle of the town at which a cloud comes into the picture and leaves it. */
const AWAY = 1500;

/** The minute by which people in a layer had died. Where nobody noted the layer, it is the last. */
export function knownFrom(
  { layers, currents }: Pick<EruptionFile, 'layers' | 'currents'>,
  layer: EruptionFile['finds'][number]['layer'],
): number {
  const over = lastPumice(layers);
  if (layer === 'pumice') return over;
  if (layer === 'unknown') return endOf({ layers });
  return currents.find(({ stopped }) => stopped === null)?.minute ?? over;
}

/** How many people lie where the layers show that they had died by a minute. */
export function found(eruption: EruptionFile, minute: number): number {
  return eruption.finds.reduce(
    (sum, { people, layer }) => sum + (minute >= knownFrom(eruption, layer) ? people : 0),
    0,
  );
}

/** The minute in which the last stone fell. */
export const lastPumice = (layers: EruptionFile['layers']): number =>
  Math.max(...layers.filter(({ what }) => what !== 'ash').map(({ to }) => to));

const clamp = (x: number) => Math.max(0, Math.min(1, x));
