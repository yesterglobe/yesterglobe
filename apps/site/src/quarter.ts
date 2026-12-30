import type { Instant, Locale } from '@atlas/chronology';
import type { Ground, LonLat, SceneFile } from '@atlas/format';
import { clip, isBeside, type Point, path, simplify, stereographic, UNIT } from './map.ts';
import { escapeHtml } from './markdown.ts';

/**
 * A quarter of a city for pages, after the map of John Snow: a stroke for everybody who died, one
 * behind the other in the house where it happened.
 */
export const QUARTER_STYLE = `
.quarter .road { fill: var(--map-land, #f4f3ee); }
.quarter .block { fill: var(--map-ink, #14212b); opacity: 0.13; fill-rule: evenodd; }
.quarter .garden { fill: #4f8a4c; opacity: 0.35; fill-rule: evenodd; }
.quarter .ways { fill: none; stroke: #7d7fb0; stroke-linecap: round; opacity: 0.3; }
.quarter .ways.near { stroke: #2389b8; opacity: 0.6; }
.quarter .line { fill: none; stroke: var(--map-ink, #14212b); stroke-width: 18; stroke-linecap: round; stroke-dasharray: 0 55; }
.quarter .dead { fill: none; stroke: var(--map-mark, #d43a1c); }
.quarter .pump { fill: #2389b8; stroke: var(--map-halo, #ffffffb0); stroke-width: 14; }
.quarter text.street { font-size: 92px; font-weight: 500; opacity: 0.72; stroke-width: 18px; }
`;

export const [WIDTH, HEIGHT] = [960, 540];
/** Metres. A stroke is as wide as a narrow house, and the next one stands behind it. */
const FRONT = 4.4;
const BEHIND = 1.7;
/** Days after the worst one, by which those had fallen ill whose day nobody wrote down. */
const LATE = 6;

export interface QuarterView {
  centre: LonLat;
  /** Kilometres to either side. */
  reach: number;
  /** Colours the streets by the pump that is nearest on foot. */
  ways?: boolean;
}

/** A piece of the map of a scene: where things lie on it, and what is drawn as an area. */
export function sheetOf(ground: SceneFile['ground'], { centre, reach }: QuarterView) {
  const flat = stereographic(centre);
  // Beyond what was drawn there is only empty paper.
  const drawn = ground.features
    .flatMap(({ geometry }) => (geometry.type === 'MultiPolygon' ? geometry.coordinates : []))
    .flatMap(([outline = []]) => outline.map(([lon, lat]) => flat(lon, lat)[0]));
  const west = drawn.reduce((a, b) => Math.min(a, b), 0);
  const east = drawn.reduce((a, b) => Math.max(a, b), 0);
  const scale = WIDTH / 2 / Math.min(reach, Math.max(0.1, Math.min(east, -west)));
  const place = ([lon, lat]: LonLat): Point => {
    const [x, y] = flat(lon, lat);
    return [WIDTH / 2 + x * scale, HEIGHT / 2 - y * scale];
  };
  const large = ([x, y]: Point): Point => [Math.round(x * UNIT), Math.round(y * UNIT)];
  const line = (points: Point[]) => path(points.map(large), false);
  const seen = ([x, y]: Point, margin = 0) =>
    x > margin && y > margin && x < WIDTH - margin && y < HEIGHT - margin;
  const shapes = (what: Ground['what']) =>
    ground.features
      .flatMap(({ properties, geometry }) =>
        properties.what === what && geometry.type === 'MultiPolygon' ? geometry.coordinates : [],
      )
      .flat()
      .map((ring) => ring.map(place))
      .filter((ring) => !isBeside(ring, WIDTH, HEIGHT))
      .map((ring) => path(clip(simplify(ring, 0.2), WIDTH, HEIGHT)))
      .join('');
  return { metre: scale / 1000, place, large, line, seen, shapes };
}

export function drawQuarter(
  { ground, outbreak, scene }: SceneFile,
  view: QuarterView,
  t: Instant,
  locale: Locale,
  label: string,
): string {
  const { metre, place, large, line, seen, shapes } = sheetOf(ground, view);
  const { ways = false } = view;
  const wells = scene.outbreak?.wells ?? [];
  const suspect = wells.findIndex((well) => well.suspect);
  const walks = (near: boolean) => {
    const streets = (outbreak?.ways ?? [])
      .filter((way) => (way.well === suspect) === near)
      .map(({ from, to, width }) => ({ points: [place(from), place(to)], width }))
      .filter(({ points }) => !isBeside(points, WIDTH, HEIGHT))
      .map(
        ({ points, width }) =>
          `<path stroke-width="${Math.round(width * metre * UNIT * 0.8)}" d="${line(points)}"/>`,
      );
    return `<g class="ways${near ? ' near' : ''}">${streets.join('')}</g>`;
  };

  const days = outbreak?.days ?? [];
  const worst = days.reduce((a, b) => (b.seized > a.seized ? b : a), days[0] ?? { t, seized: 0 });
  // From far away the strokes would touch each other.
  const step = Math.max(BEHIND * metre, 1.7);
  const half = (Math.max(FRONT * metre, 3.4) / 2) * UNIT;
  const dead = (outbreak?.houses ?? []).flatMap(({ at, facing, seized }) => {
    const angle = (facing * Math.PI) / 180;
    const [inX, inY] = [-Math.sin(angle), Math.cos(angle)];
    const front = place(at);
    return seized
      .filter((day) => (day ?? worst.t + LATE) <= t)
      .map((_, k): Point => {
        const deep = metre + step * (k + 0.5);
        return [front[0] + inX * deep, front[1] + inY * deep];
      })
      .filter((p) => seen(p))
      .map((p) => {
        const [x, y] = large(p);
        const [dx, dy] = [Math.round(-inY * half), Math.round(inX * half)];
        return `M${x - dx} ${y - dy}l${dx * 2} ${dy * 2}`;
      });
  });

  const border = scene.outbreak?.border?.line ?? [];
  const [start] = border;
  const names = new Names();
  const pumps = wells
    .map((well) => ({ well, at: place(well.at) }))
    .filter(({ well, at }) => seen(at, 12) && (ways || well.suspect));
  const pumpNames = pumps.map(({ well, at: [x, y] }) =>
    names.put(well.name[locale] ?? well.name.en, [x, y + 17], 0, 14, ''),
  );
  return [
    `<svg class="map quarter" viewBox="0 0 ${WIDTH * UNIT} ${HEIGHT * UNIT}" width="${WIDTH}" height="${HEIGHT}" role="img" aria-label="${escapeHtml(label)}">`,
    `<rect class="road" width="${WIDTH * UNIT}" height="${HEIGHT * UNIT}"/>`,
    ways ? walks(false) + walks(true) : '',
    `<path class="block" d="${shapes('block')}"/>`,
    `<path class="garden" d="${shapes('garden')}"/>`,
    ways && start ? `<path class="line" d="${line([...border, start].map(place))}"/>` : '',
    `<path class="dead" stroke-width="${Math.round(step * 0.72 * UNIT)}" d="${dead.join('')}"/>`,
    ...pumps.map(({ well, at }) => {
      const [x, y] = large(at);
      return `<circle class="pump" cx="${x}" cy="${y}" r="${well.suspect ? 62 : 42}"/>`;
    }),
    `<g class="names" aria-hidden="true">${pumpNames.join('')}${streetNames(ground, place, names)}</g>`,
    '</svg>',
  ].join('');
}

/** The name of a street along its longest straight piece, if there is room for it. */
function streetNames(
  { features }: SceneFile['ground'],
  place: (p: LonLat) => Point,
  names: Names,
): string {
  const size = 9.2;
  const longest = new Map<string, { at: Point; angle: number; length: number }>();
  for (const { properties, geometry } of features) {
    const { name } = properties;
    if (!name || geometry.type !== 'MultiLineString') continue;
    for (const street of geometry.coordinates) {
      const points = street.map(place);
      for (const [i, b] of points.entries()) {
        const a = points[i - 1];
        const at: Point | undefined = a && [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        if (!a || !at) continue;
        const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
        const length = Math.hypot(dx, dy);
        if (length <= (longest.get(name)?.length ?? name.length * size * 0.62)) continue;
        // Nobody wants to read upside down.
        const angle = (Math.atan(dy / (dx || 1e-9)) * 180) / Math.PI;
        longest.set(name, { at, angle, length });
      }
    }
  }
  return [...longest]
    .toSorted(([, a], [, b]) => b.length - a.length)
    .map(([name, { at, angle }]) => names.put(name, at, angle, size, 'street minor'))
    .join('');
}

/** Writes names, as long as they do not cover another one or leave the sheet. */
export class Names {
  readonly #taken: [x: number, y: number, room: number][] = [];

  put(name: string, [x, y]: Point, angle: number, size: number, kind: string): string {
    const length = name.length * size * 0.56;
    const turn = (angle * Math.PI) / 180;
    // A row of circles is a good enough measure of a word that stands at an angle.
    const spots = Array.from({ length: Math.ceil(length / size) + 1 }, (_, i): Point => {
      const along = Math.min(length, i * size) - length / 2;
      return [x + Math.cos(turn) * along, y + Math.sin(turn) * along];
    });
    const free = spots.every(
      ([sx, sy]) =>
        sx > size &&
        sy > size &&
        sx < WIDTH - size &&
        sy < HEIGHT - size &&
        this.#taken.every(([tx, ty, room]) => Math.hypot(sx - tx, sy - ty) > room + size * 0.6),
    );
    if (!free) return '';
    for (const [sx, sy] of spots) this.#taken.push([sx, sy, size * 0.6]);
    const [tx, ty] = [Math.round(x * UNIT), Math.round(y * UNIT)];
    const turned = angle ? ` transform="rotate(${Math.round(angle * 10) / 10} ${tx} ${ty})"` : '';
    return `<text x="${tx}" y="${ty}"${kind ? ` class="${kind}"` : ''}${turned}>${escapeHtml(name)}</text>`;
  }
}

/** On a narrow screen the style sheet writes names in this size, and leaves out what is `minor`. */
const NARROW = 27;
/** Where the key of a map begins, from the left. */
export const KEY = 35;

/** Where each row of a key stands. They have room for the large letters of a narrow screen too. */
export const keyRow = (i: number, rows: number): number => HEIGHT - 28 - (rows - 1 - i) * 28;

/**
 * Names below their places, as far as there is room. On a narrow screen there is less of it, and
 * nothing may cover the key.
 */
export function namesBelow(places: { name: string; at: Point }[], key: string[]): string {
  const [wide, narrow] = [new Names(), new Names()];
  key.forEach((text, i) => {
    const middle = KEY + (text.length * NARROW * 0.56) / 2;
    narrow.put(text, [middle, keyRow(i, key.length)], 0, NARROW, '');
  });
  return places
    .map(({ name, at: [x, y] }) => {
      const kind = narrow.put(name, [x, y + 15], 0, NARROW, '') ? '' : 'minor';
      return wide.put(name, [x, y + 15], 0, 12.5, kind);
    })
    .join('');
}
