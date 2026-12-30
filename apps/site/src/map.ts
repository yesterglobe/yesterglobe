import type { Instant, Locale } from '@atlas/chronology';
import type { LonLat } from '@atlas/format';
import type { Borders, Holding } from '@atlas/store';
import {
  angleFrom,
  type Circle,
  circleAround,
  circleAroundAll,
  EARTH_KM,
  RAD,
  roundFrom,
} from './circle.ts';
import { escapeHtml, slug } from './markdown.ts';

/**
 * Printed maps for pages: the borders of one day as SVG, without a script and without WebGL.
 * They are drawn in tenths of a pixel, so that all numbers are short and whole.
 */
export const UNIT = 10;
/** Shapes are cut so many pixels outside of the sheet, where nobody sees the cut. */
const MARGIN = 6;

export type Point = [x: number, y: number];
type Project = (lon: number, lat: number) => Point;
/** A border on the sheet, by its number. A negative one runs backwards. */
type Lines = (ref: number) => Point[];

/** An outline of water, with everything about it that is the same on every map. */
interface Shore {
  ring: LonLat[];
  circle: Circle;
  /** The ring in short pieces. Most of them lie beside a sheet, and then nobody needs their points. */
  pieces: { points: LonLat[]; circle: Circle }[];
  dateLine: LonLat[][];
}

export interface MapExtras {
  /** What the map is about. */
  at?: LonLat | undefined;
  /** Ways of armies, ships and travellers. */
  tracks?: LonLat[][];
  /** Dated places of a front. */
  places?: LonLat[];
}

interface Sheet {
  width: number;
  height: number;
  project: Project;
  /** The point that this projection sends to infinity. */
  pole: LonLat | null;
  far: (lon: number, lat: number) => boolean;
  /** Whether nothing in this circle can be on the sheet. Says no when in doubt. */
  beside: (circle: Circle) => boolean;
  /** The angle from the middle of the sheet. Beyond a right angle is the other side of the globe. */
  angle: (circle: Circle) => number;
  /** Whether names of islands have room on the water. The map of the world is too small for them. */
  labels: { size: number; large: number; most: number; onWater: boolean };
}

/** Colours come from the page if it has any, and otherwise from here. */
export const MAP_STYLE = `
.map { display: block; width: 100%; height: auto; background: var(--map-sea, #cfdde6); }
.map.world { background: none; }
.map .land { fill: var(--map-land, #f4f3ee); }
.map .states { opacity: var(--map-tint, 0.5); }
.shapes path { fill: var(--only-lines, var(--own)); stroke: var(--line, var(--own)); stroke-width: var(--line-width, 5); stroke-linejoin: round; vector-effect: non-scaling-stroke; }
.map .lines { --only-lines: none; --line: var(--map-border, #3c4c5790); --line-width: 0.8; }
.map .sea { fill: var(--map-sea, #cfdde6); fill-rule: evenodd; stroke: var(--map-coast, #6f8796); stroke-width: 0.7; vector-effect: non-scaling-stroke; }
.map .seam { fill: none; stroke: var(--map-sea, #cfdde6); stroke-width: 4; vector-effect: non-scaling-stroke; }
.map text { font: 600 115px var(--sans, system-ui, sans-serif); fill: var(--map-ink, #14212b); text-anchor: middle; dominant-baseline: central; paint-order: stroke; stroke: var(--map-halo, #ffffffb0); stroke-width: 26px; stroke-linejoin: round; }
.map .way { fill: none; stroke: var(--map-mark, #d43a1c); stroke-width: 2.5; stroke-linecap: round; stroke-linejoin: round; vector-effect: non-scaling-stroke; }
.map .dot { fill: var(--map-mark, #d43a1c); }
.map .ring { fill: none; stroke: var(--map-mark, #d43a1c); stroke-width: 2; vector-effect: non-scaling-stroke; }
`;

export class Cartographer {
  readonly #borders: Borders;
  readonly #sea: Shore[];
  readonly #lakes: Shore[];
  /** Made when a map first needs them. Every later map leaves out more, and faster. */
  readonly #arcCircles = new Map<number, Circle>();
  readonly #partCircles = new Map<number, Circle>();

  constructor(borders: Borders, sea: LonLat[][], lakes: LonLat[][] = []) {
    this.#borders = borders;
    this.#sea = sea.map(refine).map(shore);
    this.#lakes = lakes.map(shore);
  }

  world(t: Instant, locale: Locale, label: string): string {
    const width = 1200;
    const scale = width / 2 / equalEarth(180, 0)[0];
    const top = equalEarth(0, 83.6)[1] * scale;
    const bottom = equalEarth(0, -56.5)[1] * scale;
    const sheet: Sheet = {
      width,
      height: Math.round(top - bottom),
      project: (lon, lat) => {
        const [x, y] = equalEarth(lon, lat);
        return [width / 2 + x * scale, top - y * scale];
      },
      pole: null,
      far: () => false,
      beside: () => false,
      angle: () => 0,
      labels: { size: 11.5, large: 26, most: 70, onWater: false },
    };
    return this.#draw(sheet, t, locale, label, {});
  }

  /** The surroundings of a place, `reach` kilometres to either side. */
  around(
    place: LonLat,
    reach: number,
    t: Instant,
    locale: Locale,
    label: string,
    extras: MapExtras = {},
  ): string {
    const [width, height] = [960, 540];
    const centre = this.#clearView(place, reach);
    const scale = width / 2 / reach;
    const project = stereographic(centre);
    const angle = angleFrom(centre);
    const round = roundFrom(centre);
    const sheet: Sheet = {
      width,
      height,
      project: (lon, lat) => {
        const [x, y] = project(lon, lat);
        return [width / 2 + x * scale, height / 2 - y * scale];
      },
      pole: [centre[0] > 0 ? centre[0] - 180 : centre[0] + 180, -centre[1]],
      // Behind the horizon everything turns inside out.
      far: (lon, lat) => cosDistance(centre, [lon, lat]) < 0,
      beside: (circle) => {
        const seen = round(circle);
        if (!seen) return false;
        const [x, y, radius] = seen.map((km) => km * scale) as [number, number, number];
        const [left, top] = [width / 2 + x, height / 2 - y];
        return (
          left + radius < -MARGIN ||
          left - radius > width + MARGIN ||
          top + radius < -MARGIN ||
          top - radius > height + MARGIN
        );
      },
      angle,
      labels: { size: 14, large: 27, most: 24, onWater: true },
    };
    return this.#draw(sheet, t, locale, label, extras);
  }

  /**
   * This projection throws everything on the other side of the globe far out. But a coast or the date
   * line exactly opposite comes back as a line across the sheet, with land and sea on the wrong
   * sides. A step aside of a pixel or two keeps it away.
   */
  #clearView([lon, lat]: LonLat, reach: number): LonLat {
    const step = reach / 40_000;
    for (let i = 0; i < 16; i++) {
      const far = step * Math.ceil(i / 4);
      const centre: LonLat = [
        lon + far * Math.round(Math.cos((i * Math.PI) / 2)),
        lat + far * Math.round(Math.sin((i * Math.PI) / 2)),
      ];
      if (!this.#sea.some(({ ring }) => comesBack(ring, centre, reach * 1.3))) return centre;
    }
    return [lon, lat];
  }

  #draw(sheet: Sheet, t: Instant, locale: Locale, label: string, extras: MapExtras): string {
    const { width, height, project } = sheet;
    const id = `states-${slug(label)}-${Math.round(t)}`;
    const lines = this.#lines(sheet);
    const visible = ({ ring, circle }: Shore) => {
      const [angle, reach] = [sheet.angle(circle), circle[3]];
      if (angle + reach < Math.PI / 2) return true;
      return angle - reach < Math.PI / 2 && ring.some(([x, y]) => !sheet.far(x, y));
    };

    const held = this.#borders.at(t);
    const states: string[] = [];
    // Precise datasets lie on top of coarse ones.
    for (const state of held.toSorted((a, b) => a.entity.priority - b.entity.priority)) {
      const shape = state.parts
        .filter((part) => !sheet.far(...this.#borders.pole(part)))
        .filter((part) => !sheet.beside(this.#partCircle(part)))
        .flatMap((part) => this.#borders.rings(part))
        .map((refs) => path(clip([...refs].flatMap(lines), width, height)))
        .join('');
      if (!shape) continue;
      const name = escapeHtml(state.entity.name[locale] ?? state.entity.name.en);
      states.push(
        `<path style="--own:${state.entity.color}" d="${shape}"><title>${name}</title></path>`,
      );
    }

    const outline = ({ pieces }: Shore) =>
      path(
        // Cut first: the sea is one long line around the world, and a sheet shows little of it.
        simplify(
          clip(
            pieces.flatMap(({ points, circle }) =>
              (sheet.beside(circle) ? ends(points) : points).map(([lon, lat]) => project(lon, lat)),
            ),
            width,
            height,
          ),
          0.35,
        ),
      );
    const coasts = this.#sea.filter(visible);
    const seas = coasts.map(outline).join('');
    const lakes = this.#lakes.filter(visible).map(outline).join('');
    // On the map of the world these outlines enclose the sea. Seen from the middle of a region the
    // edge of the world disappears, and they enclose the land. The sheet as one more outline swaps
    // the two, unless the far pole lies behind a coast, which turns that one inside out.
    const { pole } = sheet;
    const swaps = pole ? coasts.filter(({ ring }) => contains(ring, pole)).length : 0;
    const frame = `M${-UNIT} ${-UNIT}H${(width + 1) * UNIT}V${(height + 1) * UNIT}H${-UNIT}z`;
    const sea = `${swaps % 2 === 1 ? frame : ''}${seas}`;
    // The sea ends at the date line only on paper, so its outline is painted over there.
    const within = (values: number[], size: number) =>
      Math.max(...values) > 0 && Math.min(...values) < size;
    const seam = coasts
      .flatMap(({ dateLine }) => (pole ? dateLine : []))
      .map((run) => run.filter(([lon, lat]) => !sheet.far(lon, lat)))
      .map((run) => run.map(([lon, lat]) => project(lon, lat)))
      .filter(
        (run) =>
          within(
            run.map(([x]) => x),
            width,
          ) &&
          within(
            run.map(([, y]) => y),
            height,
          ),
      )
      .map((run) => simplify(run, 0.35).map(([x, y]): Point => [x * UNIT, y * UNIT]))
      .map((run) => path(run, false))
      .join('');

    return [
      `<svg class="map${pole ? '' : ' world'}" viewBox="0 0 ${width * UNIT} ${height * UNIT}" width="${width}" height="${height}" role="img" aria-label="${escapeHtml(label)}">`,
      pole
        ? `<rect class="land" width="${width * UNIT}" height="${height * UNIT}"/>`
        : `<path class="land" d="${this.#edge(sheet)}"/>`,
      // Old borders end near a coast, seldom on it. So every state first spreads a little, the sea
      // cuts it off, and the lines are drawn again from the same shapes.
      `<g class="states"><g id="${id}" class="shapes">${states.join('')}</g></g>`,
      `<use href="#${id}" class="lines"/>`,
      `<path class="sea" d="${sea}"/>`,
      seam ? `<path class="seam" d="${seam}"/>` : '',
      lakes ? `<path class="sea" d="${lakes}"/>` : '',
      this.#marks(sheet, extras),
      `<g class="names" aria-hidden="true">${this.#names(sheet, lines, held, locale, extras)}</g>`,
      '</svg>',
    ].join('');
  }

  /**
   * The borders as lines on this sheet. Neighbours share them, so each is made once. Of a line
   * that lies beside the sheet only the ends count, and most of the world lies beside it.
   */
  #lines({ width, height, project, beside }: Sheet): Lines {
    const drawn = new Map<number, Point[]>();
    return (ref) => {
      const id = ref < 0 ? ~ref : ref;
      let points = drawn.get(id);
      if (!points) {
        const raw = this.#borders.arc(id);
        const last = raw.length - 2;
        const out = last > 0 && beside(this.#arcCircle(id));
        const all: Point[] = [];
        for (let i = 0; i <= last; i += out ? last : 2)
          all.push(project(raw[i] ?? 0, raw[i + 1] ?? 0));
        points = out || isBeside(all, width, height) ? ends(all) : simplify(all, 0.45);
        drawn.set(id, points);
      }
      return ref < 0 ? points.toReversed() : points;
    };
  }

  #arcCircle(ref: number): Circle {
    return kept(this.#arcCircles, ref < 0 ? ~ref : ref, (id) => {
      const raw = this.#borders.arc(id);
      const points: LonLat[] = [];
      for (let i = 0; i < raw.length; i += 2) points.push([raw[i] ?? 0, raw[i + 1] ?? 0]);
      return circleAround(points);
    });
  }

  /** Around the circles of its lines. That is a little more than needed, and quickly made. */
  #partCircle(part: number): Circle {
    return kept(this.#partCircles, part, () =>
      circleAroundAll(
        this.#borders.rings(part).flatMap((refs) => [...refs].map((ref) => this.#arcCircle(ref))),
      ),
    );
  }

  /** The outline of the whole world. Outside of it is nothing, not even sea. */
  #edge({ width, height, project }: Sheet): string {
    const side = (lon: number) => Array.from({ length: 91 }, (_, i) => project(lon, i * 2 - 90));
    return path(clip([...side(-180), ...side(180).reverse()], width, height));
  }

  #marks({ project }: Sheet, { at, tracks = [], places = [] }: MapExtras): string {
    const place = (p: LonLat) => project(...p).map((n) => Math.round(n * UNIT)) as Point;
    const ways = tracks.map((track) => {
      const points = track.map(place);
      const tip = arrow(points);
      return `<path class="way" d="${path(points, false)}"/>${tip ? `<path class="dot" d="${tip}"/>` : ''}`;
    });
    const dots = places.map((p) => {
      const [x, y] = place(p);
      return `<circle class="dot" cx="${x}" cy="${y}" r="24"/>`;
    });
    const centre = at && place(at);
    const mark = centre
      ? `<circle class="ring" cx="${centre[0]}" cy="${centre[1]}" r="130"/><circle class="dot" cx="${centre[0]}" cy="${centre[1]}" r="48"/>`
      : '';
    return [...ways, ...dots, mark].join('');
  }

  /**
   * Names where they fit, the largest states first. On a phone the map shrinks and the names
   * have to grow, so only those are kept there that still fit then.
   */
  #names(sheet: Sheet, lines: Lines, held: Holding[], locale: Locale, { at }: MapExtras): string {
    const { width, height, project, far, labels } = sheet;
    const taken: Box[] = [];
    const takenLarge: Box[] = [];
    if (at) {
      const [x, y] = project(...at);
      taken.push([x - 16, y - 16, x + 16, y + 16]);
      takenLarge.push([x - 30, y - 30, x + 30, y + 30]);
    }
    const used = new Set<string>();
    const out: string[] = [];
    for (const state of held) {
      if (out.length >= labels.most) break;
      const name = state.entity.name[locale] ?? state.entity.name.en;
      if (used.has(name)) continue;
      const seats = state.parts
        .filter((part) => !far(...this.#borders.pole(part)))
        .toSorted((a, b) => this.#borders.area(b) - this.#borders.area(a));
      const seen = ([x, y]: Point) => x > 0 && y > 0 && x < width && y < height;
      const poles = seats.map((part) => project(...this.#borders.pole(part)));
      const best = poles.findIndex(seen);
      const isles = labels.onWater && state.parts.every((p) => this.#borders.atSea(p));
      const part = seats[Math.max(0, best)];
      if (part === undefined) continue;
      // The middle of a large state may lie outside of the sheet while half of it is on it.
      const seat = poles[best] ?? (isles ? null : this.#middle(part, sheet, lines));
      if (!seat) continue;
      const room = isles ? Number.POSITIVE_INFINITY : this.#room(part, sheet);
      const near = isles ? seats.filter((_, i) => isBesideOf(poles[i], seat)) : [];
      const box = (size: number, [x, y]: Point): Box => {
        const [w, h] = [name.length * size * 0.56, size * 1.25];
        return [x - w / 2, y - h / 2, x + w / 2, y + h / 2];
      };
      const fits = (b: Box, others: Box[]) =>
        b[0] > 4 &&
        b[2] < width - 4 &&
        b[1] > 4 &&
        b[3] < height - 4 &&
        b[2] - b[0] < room * 1.5 &&
        !others.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]);
      // On an island a name would hide it, so it stands under the group, or above it.
      const spots = isles ? this.#shores(near, sheet, labels.size) : [seat];
      const spot = spots.find((s) => fits(box(labels.size, s), taken));
      if (!spot) continue;
      const [x, y] = spot;
      taken.push(box(labels.size, spot));
      used.add(name);
      const large = box(labels.large, spot);
      const stays = fits(large, takenLarge);
      if (stays) takenLarge.push(large);
      out.push(
        `<text x="${Math.round(x * UNIT)}" y="${Math.round(y * UNIT)}"${stays ? '' : ' class="minor"'}>${escapeHtml(name)}</text>`,
      );
    }
    return out.join('');
  }

  /** Where a name of this size stands free of the islands it belongs to: below them and above. */
  #shores(parts: number[], sheet: Sheet, size: number): Point[] {
    const points = parts.map((part) => sheet.project(...this.#borders.pole(part)));
    const half = Math.max(...parts.map((part) => this.#room(part, sheet))) / 2;
    const [xs, ys] = [points.map(([x]) => x), points.map(([, y]) => y)];
    const middle = (Math.min(...xs) + Math.max(...xs)) / 2;
    return [
      [middle, Math.max(...ys) + half + size],
      [middle, Math.min(...ys) - half - size],
    ];
  }

  /** The spot farthest from the borders and from the edges, among those on the sheet. */
  #middle(part: number, { width, height, beside }: Sheet, lines: Lines): Point | null {
    if (beside(this.#partCircle(part))) return null;
    const outline = [...(this.#borders.rings(part)[0] ?? [])].flatMap((ref) =>
      simplify(lines(ref), 3),
    );
    const ring = clip(outline, width, height, 0);
    if (ring.length < 3) return null;
    let [best, room]: [Point | null, number] = [null, 18];
    for (let x = 20; x < width; x += 20) {
      const edge = Math.min(x, width - x) / 3;
      const cuts = edge > room ? crossings(ring, x) : [];
      if (cuts.length === 0) continue;
      for (let y = 20; y < height; y += 20) {
        // Whoever has crossed the outline an odd number of times is inside.
        if (cuts.filter((at) => at < y).length % 2 === 0) continue;
        const space = Math.min(distance(ring, x, y, room), edge);
        if (space > room) [best, room] = [[x, y], space];
      }
    }
    return best;
  }

  /** How wide a part is on the sheet, as far as it can be seen. */
  #room(part: number, { width, height, project }: Sheet): number {
    let [low, high] = [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];
    for (const ref of this.#borders.rings(part)[0] ?? []) {
      const points = this.#borders.arc(ref);
      const step = Math.max(2, 2 * Math.floor(points.length / 80));
      for (let i = 0; i < points.length; i += step) {
        const [x, y] = project(points[i] ?? 0, points[i + 1] ?? 0);
        if (y < -height / 2 || y > height * 1.5) continue;
        low = Math.min(low, Math.max(0, x));
        high = Math.max(high, Math.min(width, x));
      }
    }
    return Math.max(0, high - low);
  }
}

type Box = [left: number, top: number, right: number, bottom: number];

/** Whether a line behind the globe would be drawn closer to the centre than so many kilometres. */
function comesBack(ring: LonLat[], centre: LonLat, least: number): boolean {
  const project = stereographic(centre);
  const near = ([, lat]: LonLat) => Math.abs(lat + centre[1]) < 3;
  const behind = ([x, y]: Point) => Math.hypot(x, y) > 2 * EARTH_KM;
  return ring.some((b, i) => {
    const a = ring[i - 1];
    if (!a || (!near(a) && !near(b))) return false;
    const line = [project(...a), project(...b)];
    return line.every(behind) && distance(line, 0, 0, least) === 0;
  });
}

/** A map as a file of its own brings its colours along. */
export function standalone(svg: string, style: string): string {
  return svg
    .replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" ')
    .replace('">', `"><style>${style}</style>`);
}

/** Whether two islands on the sheet are so close that one name does for both. */
const isBesideOf = (a: Point | undefined, b: Point) =>
  a !== undefined && Math.hypot(a[0] - b[0], a[1] - b[1]) < 90;

/** Equal Earth: true to area, so that no country looks larger than it is. */
export function equalEarth(lon: number, lat: number): Point {
  const [a1, a2, a3, a4] = [1.340264, -0.081106, 0.000893, 0.003796];
  const m = Math.sqrt(3) / 2;
  const t = Math.asin(m * Math.sin(lat * RAD));
  const t2 = t * t;
  const t6 = t2 * t2 * t2;
  return [
    (lon * RAD * Math.cos(t)) / (m * (a1 + 3 * a2 * t2 + t6 * (7 * a3 + 9 * a4 * t2))),
    t * (a1 + a2 * t2 + t6 * (a3 + a4 * t2)),
  ];
}

/** True to angles, in kilometres from the centre. Good for a region, wherever it is. */
export function stereographic([lon0, lat0]: LonLat): Project {
  const [sin0, cos0] = [Math.sin(lat0 * RAD), Math.cos(lat0 * RAD)];
  return (lon, lat) => {
    const [sin, cos] = [Math.sin(lat * RAD), Math.cos(lat * RAD)];
    const turn = (lon - lon0) * RAD;
    const c = sin0 * sin + cos0 * cos * Math.cos(turn);
    // Exactly opposite would be endless. A larger limit would pull the places around it back in.
    const k = (2 * EARTH_KM) / Math.max(1 + c, 1e-9);
    return [k * cos * Math.sin(turn), k * (cos0 * sin - sin0 * cos * Math.cos(turn))];
  };
}

function cosDistance([lon0, lat0]: LonLat, [lon, lat]: LonLat): number {
  return (
    Math.sin(lat0 * RAD) * Math.sin(lat * RAD) +
    Math.cos(lat0 * RAD) * Math.cos(lat * RAD) * Math.cos((lon - lon0) * RAD)
  );
}

function kept<K, V>(known: Map<K, V>, key: K, make: (key: K) => V): V {
  const found = known.get(key);
  if (found !== undefined) return found;
  const made = make(key);
  known.set(key, made);
  return made;
}

/** So many points make one piece of a coast. */
const PIECE = 48;

function shore(ring: LonLat[]): Shore {
  const pieces = Array.from({ length: Math.ceil(ring.length / PIECE) }, (_, i) =>
    ring.slice(i * PIECE, (i + 1) * PIECE),
  );
  return {
    ring,
    circle: circleAround(ring),
    pieces: pieces.map((points) => ({ points, circle: circleAround(points) })),
    dateLine: alongTheDateLine(ring),
  };
}

/** The edge of the world map is drawn with four corners, but it is round on most sheets. */
function refine(ring: LonLat[]): LonLat[] {
  return ring.flatMap((p, i) => {
    const next = ring[i + 1];
    if (!next) return [p];
    const steps = Math.ceil(Math.max(Math.abs(next[0] - p[0]), Math.abs(next[1] - p[1])) / 2);
    return Array.from({ length: Math.max(1, steps) }, (_, k): LonLat => {
      const f = k / Math.max(1, steps);
      return [p[0] + (next[0] - p[0]) * f, p[1] + (next[1] - p[1]) * f];
    });
  });
}

/** The pieces of an outline that run along the edge of the world and not along a coast. */
export function alongTheDateLine(ring: LonLat[]): LonLat[][] {
  const runs: LonLat[][] = [];
  let run: LonLat[] = [];
  for (const p of ring) {
    if (Math.abs(p[0]) > 179.999 && (!run[0] || run[0][0] === p[0])) run.push(p);
    else {
      runs.push(run);
      run = Math.abs(p[0]) > 179.999 ? [p] : [];
    }
  }
  return [...runs, run].filter((points) => points.length > 1);
}

/** Douglas and Peucker: leaves out what nobody would see. First and last point always stay. */
export function simplify(points: Point[], tolerance: number): Point[] {
  if (points.length < 3) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const open: [number, number][] = [[0, points.length - 1]];
  for (let range = open.pop(); range; range = open.pop()) {
    const [from, to] = range;
    const [a, b] = [points[from] as Point, points[to] as Point];
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const length = Math.hypot(dx, dy);
    let [worst, at] = [tolerance, 0];
    for (let i = from + 1; i < to; i++) {
      const p = points[i] as Point;
      // A closed line begins where it ends, and there only the distance counts.
      const d =
        length < 1e-9
          ? Math.hypot(p[0] - a[0], p[1] - a[1])
          : Math.abs((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / length;
      if (d > worst) [worst, at] = [d, i];
    }
    if (at === 0) continue;
    keep[at] = 1;
    open.push([from, at], [at, to]);
  }
  return points.filter((_, i) => keep[i]);
}

/** Whether a line lies completely on one side of the sheet, so that no part of it can be seen. */
export function isBeside(points: Point[], width: number, height: number, margin = MARGIN): boolean {
  return (
    points.every(([x]) => x < -margin) ||
    points.every(([x]) => x > width + margin) ||
    points.every(([, y]) => y < -margin) ||
    points.every(([, y]) => y > height + margin)
  );
}

/** First and last point, where other lines go on. */
const ends = <T>(points: T[]): T[] => points.filter((_, i) => i === 0 || i === points.length - 1);

/** Sutherland and Hodgman: cuts a ring at a frame that lies a little outside of the sheet. */
export function clip(ring: Point[], width: number, height: number, margin = MARGIN): Point[] {
  const sides: [axis: 0 | 1, limit: number, sign: 1 | -1][] = [
    [0, -margin, 1],
    [0, width + margin, -1],
    [1, -margin, 1],
    [1, height + margin, -1],
  ];
  let points = ring;
  for (const [axis, limit, sign] of sides) {
    const inside = (p: Point) => (p[axis] - limit) * sign >= 0;
    if (points.every(inside)) continue;
    const out: Point[] = [];
    points.forEach((p, i) => {
      const before = points[(i + points.length - 1) % points.length] as Point;
      if (inside(p) !== inside(before)) {
        const f = (limit - before[axis]) / (p[axis] - before[axis]);
        out.push([before[0] + (p[0] - before[0]) * f, before[1] + (p[1] - before[1]) * f]);
      }
      if (inside(p)) out.push(p);
    });
    points = out;
  }
  return points;
}

/** Whether a point lies inside of a ring, on a map where west and east are the edges. */
function contains(ring: LonLat[], [x, y]: LonLat): boolean {
  let inside = false;
  ring.forEach(([bx, by], i) => {
    const [ax, ay] = ring[(i + ring.length - 1) % ring.length] as LonLat;
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  });
  return inside;
}

/** Where a line from north to south meets a ring. */
function crossings(ring: Point[], x: number): number[] {
  const found: number[] = [];
  let [ax, ay] = ring.at(-1) ?? [0, 0];
  for (const [bx, by] of ring) {
    if (ax > x !== bx > x) found.push(((by - ay) * (x - ax)) / (bx - ax) + ay);
    [ax, ay] = [bx, by];
  }
  return found;
}

/** How far a point is from the nearest line of a ring, or 0 as soon as it is closer than `least`. */
function distance(ring: Point[], x: number, y: number, least: number): number {
  let nearest = Number.POSITIVE_INFINITY;
  let [ax, ay] = ring.at(-1) ?? [0, 0];
  for (const [bx, by] of ring) {
    const [dx, dy] = [bx - ax, by - ay];
    const f = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    nearest = Math.min(nearest, Math.hypot(x - ax - f * dx, y - ay - f * dy));
    if (nearest < least) return 0;
    [ax, ay] = [bx, by];
  }
  return nearest;
}

/** Steps instead of positions: most of them have one or two digits. */
export function path(points: Point[], closed = true): string {
  const factor = closed ? UNIT : 1;
  let [x, y] = [0, 0];
  let text = '';
  let count = 0;
  points.forEach((p, i) => {
    const [px, py] = [Math.round(p[0] * factor), Math.round(p[1] * factor)];
    if (i > 0 && px === x && py === y) return;
    const [dx, dy] = [px - x, py - y];
    text += i === 0 ? `M${px} ${py}l` : `${gap(dx, count === 1)}${gap(dy)}`;
    count++;
    [x, y] = [px, py];
  });
  return count < (closed ? 3 : 2) ? '' : `${text}${closed ? 'z' : ''}`;
}
const gap = (n: number, first = false) => (n < 0 || first ? String(n) : ` ${n}`);

function arrow(points: Point[]): string | null {
  const [a, b] = [points.at(-2), points.at(-1)];
  if (!a || !b) return null;
  const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const corner = (turn: number, length: number) =>
    `${Math.round(b[0] + Math.cos(angle + turn) * length)} ${Math.round(b[1] + Math.sin(angle + turn) * length)}`;
  return `M${corner(0, 90)}L${corner(2.5, 100)}L${corner(-2.5, 100)}z`;
}
