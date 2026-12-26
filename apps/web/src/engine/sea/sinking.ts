import type { Instant, Locale } from '@atlas/chronology';
import type { SinkingFile } from '@atlas/format';
import { type Camera, cameraOf, type Pose, type Room, TAN } from '../camera.ts';
import type { Observable } from '../emitter.ts';
import { Hand } from '../hand.ts';
import type { Frame } from '../layer.ts';
import { type Name, Names } from '../names.ts';
import type { Inset, Passage, Zone } from '../passage.ts';
import { Quality } from '../quality.ts';
import { sunAbove } from '../sun.ts';
import {
  type Axes,
  add,
  cross,
  dot,
  inward,
  len,
  mul,
  outward,
  smooth,
  sub,
  type Vec,
} from '../vector.ts';
import { Darkroom } from './darkroom.ts';
import { Director, type Part } from './director.ts';
import { type Afloat, Fleet, seat } from './fleet.ts';
import { heaven, starAt, towardsSun } from './heaven.ts';
import type { Light } from './light.ts';
import {
  BRIDGE,
  DECK,
  FORECASTLE,
  FUNNEL_TOP,
  FUNNELS,
  HOUSE,
  half,
  LENGTH,
  NEST,
  RAKE,
} from './lines.ts';
import { type Entry, entries } from './log.ts';
import { lying, Motion, type Piece } from './motion.ts';
import { chance, funnel, hullOf } from './olympic.ts';
import { carpathia, iceberg, lifeboat, oars } from './shapes.ts';
import { type Item, Solids } from './solids.ts';
import { Sparks } from './sparks.ts';
import { STARS } from './stars.ts';
import { Water } from './water.ts';

/** What the instruments show. */
export interface Watch {
  /** Seconds since the first moment. */
  t: number;
  part: number;
  /** Degrees by which the bow points down, and to starboard. */
  trim: number;
  list: number;
}

const DAY = 86_400;
const WARM = [1, 0.62, 0.27] as const;
const COLD = [0.6, 0.74, 1] as const;
const VEIL = 0.7;
/** Seconds of viewing that a rocket takes from the deck until its last star is out. */
const ROCKET = 5.2;
const FLOE = 26;

/**
 * The last hours of a ship, seen from the water. A scene beside the map with its own canvas, like
 * the voyage: the map knows no waves, no lamps and nothing smaller than a street.
 */
export class SinkingScene implements Passage {
  readonly file: SinkingFile;
  readonly ship;
  readonly zone: Zone;
  readonly director: Director;
  readonly watch: Observable<Watch | null>;
  readonly element: HTMLDivElement;
  readonly log: Entry[];

  readonly #motion: Motion;
  readonly #fleet: Fleet;
  readonly #canvas: HTMLCanvasElement;
  readonly #gl: WebGL2RenderingContext;
  readonly #room: Darkroom;
  readonly #solids: Solids;
  readonly #water: Water;
  readonly #sparks: Sparks;
  readonly #quality = new Quality(window.devicePixelRatio, 0.6);
  readonly #names: Names;
  readonly #hand: Hand;
  readonly #floes: { p: Vec; scale: Vec; heading: number; shape: string }[] = [];
  readonly #lost: { p: Vec; from: number; until: number; warm: number }[] = [];
  readonly #berg: { p: Vec; heading: number };
  #aboard = false;
  #cover = 0;
  #light = 0;
  /** How far the water has come past the ship, at the true speed whatever the pace. */
  #drift: [number, number] = [0, 0];
  #pace = 0;
  #last: { t: number; part: Part } | null = null;

  constructor(parent: HTMLElement, file: SinkingFile, watch: Observable<Watch | null>) {
    this.file = file;
    this.watch = watch;
    this.ship = { type: 'sinking', file } as const;
    this.zone = file.clock;
    this.log = entries(file);
    this.#motion = new Motion(file);
    this.#fleet = new Fleet(this.#motion);
    this.director = new Director(this.#motion, this.#fleet);
    this.element = document.createElement('div');
    this.element.className = 'voyage';
    this.#canvas = document.createElement('canvas');
    this.element.append(this.#canvas);
    parent.append(this.element);
    const gl = this.#canvas.getContext('webgl2', {
      antialias: false,
      depth: false,
      alpha: false,
      powerPreference: 'high-performance',
    });
    if (!gl) throw new Error('No second WebGL context');
    this.#gl = gl;
    this.#room = new Darkroom(gl);
    this.#solids = new Solids(gl);
    this.#water = new Water(gl);
    this.#sparks = new Sparks(gl);
    this.#build();
    this.#berg = this.#meeting();
    this.#ice();
    this.#people();
    this.#hand = new Hand(this.element);
    this.#names = new Names(this.element);
  }

  dispose(): void {
    this.#gl.getExtension('WEBGL_lose_context')?.loseContext();
    this.element.remove();
  }

  // Time ---------------------------------------------------------------------

  seconds(now: Instant): number {
    return (now - this.file.zero) * DAY;
  }
  instant(t: number): Instant {
    return this.file.zero + t / DAY;
  }
  part(now: Instant): Part {
    return this.director.part(this.seconds(now));
  }
  #within(now: Instant): number {
    return Math.max(0, Math.min(this.file.length, this.seconds(now)));
  }

  // Coming and going ---------------------------------------------------------

  get aboard(): boolean {
    return this.#aboard;
  }
  get covers(): boolean {
    return this.#cover === 1;
  }
  get visible(): boolean {
    return this.#cover > 0;
  }
  board(): void {
    if (this.#aboard) return;
    this.#aboard = true;
    this.#last = null;
    this.#light = 0;
    this.#hand.reset();
    this.element.dataset.aboard = '';
  }
  leave(): void {
    this.#aboard = false;
    delete this.element.dataset.aboard;
    this.watch.set(null);
  }

  measure(now: Instant): void {
    if (!this.#aboard) {
      this.watch.set(null);
      return;
    }
    const t = this.#within(now);
    const pieces = this.#motion.pieces(t);
    const { trim, list } = pieces.at(-1) as Piece;
    this.watch.set({ t, part: this.director.parts.indexOf(this.director.part(t)), trim, list });
  }

  // Building -----------------------------------------------------------------

  #build(): void {
    const { broken, rescue } = this.file;
    this.#solids.add('whole', hullOf(0, LENGTH));
    if (broken) {
      this.#solids.add('bow', hullOf(0, broken.at));
      this.#solids.add('stern', hullOf(broken.at, LENGTH));
    }
    this.#solids.add('funnel', funnel());
    this.#solids.add('lifeboat', lifeboat());
    this.#solids.add('oars', oars());
    for (const i of [1, 2, 3]) this.#solids.add(`ice-${i}`, iceberg(i * 5));
    if (rescue) this.#solids.add('rescue', carpathia(rescue.length, rescue.breadth));
    const stars: number[] = [];
    const put = (way: Vec, magnitude: number, tint: number) => {
      const bright = 10 ** (-0.4 * (magnitude - 1.4));
      const color = [0.86 + 0.2 * tint, 0.95 - 0.02 * tint, 1.08 - 0.34 * tint];
      const size = 2.1 + 1.9 * Math.min(1.5, bright ** 0.4);
      stars.push(...way, 0, ...color.map((c) => c * Math.min(7, 0.08 + 3.4 * bright ** 0.6)), size);
    };
    for (const [ra, dec, magnitude, tint] of STARS) put(starAt(ra, dec), magnitude, tint);
    // The faint ones between them stand anywhere: nobody could tell them apart.
    for (let i = 0; i < 15_000; i++) {
      const z = 2 * chance(i + 0.3) - 1;
      const a = chance(i + 0.6) * 360;
      const way = starAt(a, Math.asin(z) / (Math.PI / 180));
      // There are more of them towards the Milky Way.
      const aside = Math.abs(dot(way, [-0.8677, -0.1981, 0.4559]));
      if (chance(i + 0.8) > 0.32 + 0.68 * Math.exp(-((aside / 0.2) ** 2))) continue;
      put(way, 4.7 + 2.2 * chance(i + 0.9) ** 0.6, chance(i + 0.1));
    }
    this.#sparks.heaven(stars);
  }

  /** The iceberg lies where the bow touched it. */
  #meeting(): { p: Vec; heading: number } {
    const { iceberg: berg, ship } = this.file;
    const [e, n] = this.#motion.place(berg.t);
    const heading = this.#motion.heading(berg.t);
    const [ahead, port] = lying(heading, 0, 0);
    const side = berg.side === 'port' ? 1 : -1;
    const along = ship.pivot - berg.at - 8;
    const aside = (half(berg.at, 0) + FLOE) * side;
    return {
      p: add([e, n, 0], add(mul(ahead, along), mul(port, aside))),
      heading: heading + 14,
    };
  }

  /** Ice all around, as the morning showed it. Where each one was, nobody noted. */
  #ice(): void {
    const { rescue } = this.file;
    if (!rescue) return;
    const [e, n] = this.#fleet.harbour;
    // Where the camera will stand, on a wide screen and on a phone.
    const adrift = this.director.parts.find(({ what }) => what === 'adrift')?.start ?? rescue.t;
    const eyes: Vec[] = [];
    for (let t = adrift; t < this.file.length; t += 120)
      for (const [aspect, high] of [
        [1.78, 0.8],
        [0.46, 0.5],
      ] as const) {
        const { target, back, far } = this.director.shot(t, { aspect, wide: 1, high });
        eyes.push(add(target, mul(back, far)));
      }
    for (let i = 0; i < 26; i++) {
      const a = i * 2.39996 + chance(i + 3);
      // None of them stands between the camera and the ship, see MORNING in director.ts.
      const open = Math.sin(a) < -0.2 || Math.cos(a) > 0.2 ? 0 : 900;
      const far = 420 + open + 7600 * ((i + 1) / 26) ** 1.6;
      const high = 9 + 34 * chance(i + 41) ** 1.7 + far * 0.0016;
      const wide = high * (0.9 + 0.8 * chance(i + 61));
      const p: Vec = [e + Math.sin(a) * far, n + Math.cos(a) * far, 0];
      if (eyes.some((eye) => Math.hypot(eye[0] - p[0], eye[1] - p[1]) < 480 + 2 * wide)) continue;
      this.#floes.push({
        p,
        scale: [wide, wide, high],
        heading: chance(i + 81) * 360,
        shape: `ice-${1 + (i % 3)}`,
      });
    }
  }

  /** One light for each of the dead. Where they were, nobody knows. */
  #people(): void {
    const { people, broken, cries, length } = this.file;
    const gone = broken?.stern.at(-1)?.t ?? length;
    const until = cries ?? gone + 1800;
    const [e, n] = this.#motion.place(gone);
    const h = (this.#motion.heading(gone) * Math.PI) / 180;
    for (let i = 0; i < people.died; i++) {
      // In groups, as people hold on to each other.
      const group = Math.floor(chance(i + 0.17) * 90);
      const ring = 14 + 118 * chance(group + 500) ** 0.8;
      const a = chance(group + 600) * Math.PI * 2;
      const loose = 3 + 13 * chance(group + 700);
      const b = chance(i + 0.37) * Math.PI * 2;
      const c = loose * Math.sqrt(chance(i + 0.57));
      const [x, y] = [
        Math.cos(a) * ring * 1.35 + Math.cos(b) * c - 40,
        Math.sin(a) * ring + Math.sin(b) * c,
      ];
      this.#lost.push({
        p: [e + Math.sin(h) * x - Math.cos(h) * y, n + Math.cos(h) * x + Math.sin(h) * y, 0.14],
        from: gone - 190 * chance(i + 0.77) ** 1.6,
        // Few minutes in this water are enough. The last ones are heard for longer.
        until: gone + (until - gone) * (0.12 + 0.88 * chance(i + 0.97) ** 1.15),
        warm: chance(i + 0.27),
      });
    }
  }

  // Drawing ------------------------------------------------------------------

  update(frame: Frame, elapsed: number, inset: Inset, locale: Locale): void {
    const { dt, still } = frame;
    const step = still ? 1 : dt / 0.6;
    this.#cover = Math.max(0, Math.min(1, this.#cover + (this.#aboard ? step : -step)));
    this.element.style.opacity = String(this.#cover);
    if (!this.visible) return;

    const t = this.#within(frame.now);
    const part = this.director.part(t);
    this.#pace = frame.speed > 0 ? frame.speed * DAY : part.pace;
    const jump = this.#last && Math.abs(t - this.#last.t) > Math.max(200, this.#pace * dt * 5);
    if (!this.#last || jump) {
      this.#light = 0;
      this.#hand.reset();
    } else if (this.#last.part !== part) this.#hand.rest = true;
    this.#last = { t, part };
    this.#light = Math.min(1, this.#light + (still ? 1 : dt / VEIL));

    const size = this.#resize(elapsed, frame.speed > 0 || this.#hand.busy);
    const { clientWidth: width, clientHeight: height } = this.element;
    const room: Room = {
      aspect: width / height,
      wide: Math.max(0.3, (width - inset.left - inset.right) / width),
      high: Math.max(0.3, (height - inset.top - inset.bottom) / height),
    };
    const pose = this.#byHand(this.director.shot(t, room), dt);
    const camera = cameraOf(pose, room.aspect, [
      (inset.left - inset.right) / width,
      (inset.bottom - inset.top) / height,
    ]);
    const speed = this.#motion.speed(t);
    const h = (this.#motion.heading(t) * Math.PI) / 180;
    const run = frame.speed > 0 ? dt : 0;
    this.#drift = [
      this.#drift[0] + Math.sin(h) * speed * run,
      this.#drift[1] + Math.cos(h) * speed * run,
    ];
    this.#paint(t, frame, camera, size, height);
    this.#name(t, camera, locale, [width, height]);
  }

  #resize(elapsed: number, moving: boolean): [number, number] {
    const ratio = this.#quality.measure(elapsed, moving, window.devicePixelRatio);
    const { clientWidth, clientHeight } = this.element;
    const size: [number, number] = [
      Math.max(1, Math.round(clientWidth * ratio)),
      Math.max(1, Math.round(clientHeight * ratio)),
    ];
    if (this.#canvas.width !== size[0] || this.#canvas.height !== size[1])
      [this.#canvas.width, this.#canvas.height] = size;
    return size;
  }

  #byHand(pose: Pose, dt: number): Pose {
    const hand = this.#hand;
    hand.settle(dt);
    const lift = Math.asin(Math.max(-1, Math.min(1, pose.back[2])));
    const compass = Math.atan2(pose.back[0], pose.back[1]) - hand.yaw;
    const far = Math.max(18, Math.min(6000, pose.far * hand.zoom));
    // Never below the water.
    const least = Math.asin(Math.max(-1, Math.min(1, (1.7 - pose.target[2]) / far)));
    const pitch = Math.max(least, Math.min(1.5, lift + hand.pitch));
    return {
      ...pose,
      far,
      back: [
        Math.sin(compass) * Math.cos(pitch),
        Math.cos(compass) * Math.cos(pitch),
        Math.sin(pitch),
      ],
    };
  }

  #paint(t: number, frame: Frame, camera: Camera, size: [number, number], height: number): void {
    const [lon, lat] = this.file.at;
    const now = this.instant(t);
    const rocket = this.#rocket(t);
    const light: Light = {
      height: sunAbove(now, lon, lat),
      sun: towardsSun(now, lon, lat),
      lamps: this.#lamps(t, frame.wall),
      flash: rocket ? { at: rocket.at, much: rocket.flash } : { at: [0, 0, 100], much: 0 },
    };
    const boats = this.#fleet.boats(t);
    const items = this.#things(t, boats);
    const pieces = this.#motion.pieces(t);
    const [piece] = pieces as [Piece];
    if (light.lamps > 0)
      for (const item of items)
        if (item.beside) item.beside = [...nearest(pieces, item.at), light.lamps];
    this.#shine(t, frame.wall, boats, light, camera);
    const axes: Axes = heaven(now, lon, lat);
    const [east, north] = this.#motion.place(t);
    const bow: [number, number] = [piece.p[0], piece.p[1]];
    const speed = this.#motion.speed(t);

    const draw = (mirrored: boolean, [, high]: [number, number]) => {
      const looks = { pixel: high / 2 / TAN, ratio: high / Math.max(1, height), axes };
      this.#water.air(camera, light, mirrored, axes);
      this.#solids.draw(items, camera, light, mirrored);
      if (!mirrored) {
        const picture = this.#room.mirror;
        if (picture)
          this.#water.sea(camera, light, picture, size, frame.wall, {
            bow,
            place: [east, north],
            heading: this.#motion.heading(t),
            speed,
            drift: this.#drift,
          });
      }
      this.#sparks.draw(camera, light, mirrored, looks);
    };
    draw(true, this.#room.reflect(size));
    this.#room.expose();
    draw(false, size);
    const fade = this.#light * this.#light * (3 - 2 * this.#light);
    // By day the eye needs less light.
    const day = Math.max(0, Math.min(1, (light.height + 9) / 16));
    // When the lights of the ship are gone, eyes get used to the dark and see more stars.
    const used = smooth((t - this.file.lights) / 1800);
    const night = 3.3 + 2.6 * used;
    this.#room.develop({ expose: night + (1.25 - night) * day, glow: 0.05 - 0.02 * day, fade });
  }

  /** The lamps burned until shortly before the end, flashed once and went out. */
  #lamps(t: number, wall: number): number {
    const { lights } = this.file;
    if (t > lights + 9) return 0;
    if (t > lights) {
      const s = t - lights;
      return s < 1.5 ? 0 : s < 4 ? 1.5 : Math.max(0, 0.5 - (s - 4) / 6);
    }
    // Towards the end they turned red.
    const weak = Math.max(0, 1 - (lights - t) / 700);
    return 1 - 0.55 * weak + 0.04 * weak * Math.sin(wall * 23);
  }

  #things(t: number, boats: Afloat[]): Item[] {
    const { file } = this;
    const items: Item[] = [];
    const pieces = this.#motion.pieces(t);
    for (const piece of pieces) {
      if (piece.p[2] < -900) continue;
      const shape = pieces.length === 1 ? 'whole' : piece.from === 0 ? 'bow' : 'stern';
      items.push({ shape, at: piece.p, axes: piece.axes, sheer: true });
      for (const [i, x] of FUNNELS.entries()) {
        if (x < piece.from || x >= piece.to) continue;
        const falls = file.funnels.find(({ funnel: which }) => which === i + 1)?.falls;
        let axes = piece.axes;
        let at = this.#motion.onBoard(piece, x, 0, 0);
        if (falls !== undefined && t > falls) {
          // Forward and to starboard, turning around its foot.
          const s = Math.min(1.7, ((t - falls) / 7) ** 2);
          const [forward, port, up] = piece.axes;
          const way = add(mul(forward, 0.75), mul(port, -0.66));
          const aside = cross(up, way);
          const spin = (v: Vec): Vec =>
            add(
              add(mul(v, Math.cos(s)), mul(cross(aside, v), Math.sin(s))),
              mul(aside, dot(aside, v) * (1 - Math.cos(s))),
            );
          axes = [spin(forward), spin(port), spin(up)];
          const foot = DECK.boat + 2;
          const sunk = Math.max(0, t - falls - 9) * 0.9;
          at = add(at, add(mul(sub(up, axes[2]), foot), [0, 0, -sunk]));
          if (t > falls + 60) continue;
        }
        items.push({ shape: 'funnel', at, axes });
      }
    }
    for (const { boat, p, axes, state, rowing } of boats) {
      const small = boat.kind === 'cutter' ? 0.84 : boat.kind === 'collapsible' ? 0.92 : 1;
      items.push({
        shape: 'lifeboat',
        at: p,
        axes,
        scale: [small, small, boat.kind === 'collapsible' ? 0.72 : small],
        lamps: state === 'water' ? 0 : this.#lamps(t, 0),
        beside: [0, 0, 0, 0],
      });
      if (state === 'water' && rowing) items.push({ shape: 'oars', at: p, axes });
    }
    const flat = (heading: number) => lying(heading, 0, 0);
    items.push({
      shape: 'ice-1',
      at: this.#berg.p,
      axes: flat(this.#berg.heading),
      scale: [FLOE * 1.05, FLOE * 1.05, file.iceberg.high],
      beside: [0, 0, 0, 0],
    });
    const other = this.#other(t);
    if (other) {
      items.push({ shape: 'rescue', at: other.p, axes: other.axes, other: true, lamps: 1 });
      for (const { p, scale, heading, shape } of this.#floes)
        items.push({ shape, at: p, axes: flat(heading), scale });
    }
    return items;
  }

  /** The ship that comes to help. It slows down over the last miles, between the ice. */
  #other(t: number): { p: Vec; axes: Axes } | null {
    const { rescue } = this.file;
    if (!rescue) return null;
    const left = Math.max(0, rescue.t - t);
    const away = left < 900 ? (left * left) / 200 : 4050 + (left - 900) * 9;
    if (away > 30_000) return null;
    const [e, n] = this.#fleet.harbour;
    const a = (rescue.from * Math.PI) / 180;
    const heading = rescue.from + 180 + Math.min(1, Math.max(0, t - rescue.t + 700) / 1100) * 34;
    const axes = lying(heading, 0, 0);
    const middle = rescue.length / 2;
    return {
      p: add([e + Math.sin(a) * away, n + Math.cos(a) * away, 0], mul(axes[0], middle)),
      axes,
    };
  }

  #rocket(t: number): { at: Vec; flash: number; s: number; high: number } | null {
    const long = ROCKET * Math.max(1, this.#pace);
    const start = this.file.rockets.findLast((at) => at <= t);
    if (start === undefined || t > start + long) return null;
    const s = (t - start) / long;
    const piece = this.#motion.piece(t, HOUSE);
    const foot = this.#motion.onBoard(piece, HOUSE, -12, DECK.boat + 2);
    const rise = Math.min(1, s / 0.24);
    const high = foot[2] + 190 * (1 - (1 - rise) ** 2);
    const since = s - 0.24;
    const flash = since < 0 ? 0 : Math.exp(-since * 9) * Math.min(1, since * 60);
    return { at: [foot[0] - 14 * rise, foot[1] + 9 * rise, high], flash, s, high };
  }

  /** Everything that gives light by itself. */
  #shine(t: number, wall: number, boats: Afloat[], light: Light, camera: Camera): void {
    const sparks = this.#sparks;
    sparks.clear();
    const { file } = this;
    const dim = 1 - Math.max(0, Math.min(1, (light.height + 7) / 9));
    const lit = (color: readonly number[], much: number) => color.map((c) => c * much);

    for (const { boat, p, axes, people } of boats) {
      if (dim <= 0) break;
      const high = boat.washed ? 0.5 : 0;
      const upside = boat.id === 'b' && boat.washed && t > boat.lowered;
      for (let i = 0; i < people; i++) {
        const [x, y, z] = seat(i);
        const at = upside
          ? add(p, [
              axes[0][0] * x - axes[1][0] * y * 0.7,
              axes[0][1] * x - axes[1][1] * y * 0.7,
              0.8,
            ])
          : add(p, outward(axes, [x, y, z + high * 0.3]));
        const flicker = 0.86 + 0.14 * Math.sin(wall * 1.3 + i * 2.1);
        sparks.add(at, 0.3, lit(WARM, 2.1 * dim * flicker), 1.5);
      }
    }

    for (const [i, { p, from, until, warm }] of this.#lost.entries()) {
      if (t < from || t > until + 120) continue;
      const come = Math.min(1, (t - from) / 14);
      const go = Math.max(0, Math.min(1, (until + 120 - t) / 240));
      const much = come * go * (0.8 + 0.2 * Math.sin(wall * 1.1 + i));
      const color = COLD.map((c, k) => c + ((WARM[k] ?? 1) - c) * warm * 0.7);
      const swell = 0.03 * Math.sin(wall * 0.7 + p[0] * 0.09);
      sparks.add([p[0], p[1], p[2] + swell], 0.3, lit(color, 1.9 * much), 1.5);
    }

    const pieces = this.#motion.pieces(t);
    for (const piece of pieces) {
      const lamp = (
        x: number,
        y: number,
        z: number,
        color: readonly number[],
        much: number,
        wide = 0.5,
      ) => {
        if (x < piece.from || x > piece.to) return;
        const at = this.#motion.onBoard(piece, x, y, z);
        if (at[2] > -0.2) sparks.add(at, wide, lit(color, much * light.lamps), 1.6);
      };
      lamp(FORECASTLE + 6, 0, NEST + 13, [1, 0.86, 0.64], 9, 0.7);
      lamp(HOUSE + 1, 14.4, DECK.boat + 2.1, [1, 0.1, 0.05], 5);
      lamp(HOUSE + 1, -14.4, DECK.boat + 2.1, [0.1, 1, 0.4], 4);
      for (let x = HOUSE + 8; x < 208; x += 9.5)
        for (const side of [1, -1]) lamp(x, side * 8.4, DECK.boat + 2.5, WARM, 3.4, 0.34);
      for (const x of [BRIDGE - 1, 217, 229]) lamp(x, 0, DECK.a - 0.5, WARM, 3, 0.34);
    }

    const other = this.#other(t);
    if (other) {
      const put = (
        x: number,
        y: number,
        z: number,
        color: readonly number[],
        much: number,
        wide: number,
      ) => sparks.add(add(other.p, outward(other.axes, [-x, y, z])), wide, lit(color, much), 1.8);
      if (dim > 0) {
        put(28, 0, 31, [1, 0.9, 0.7], 16 * dim, 0.9);
        put(56, 0, 38, [1, 0.9, 0.7], 16 * dim, 0.9);
        put(50, 9, 16, [1, 0.1, 0.05], 5 * dim, 0.6);
        put(50, -9, 16, [0.1, 1, 0.4], 4 * dim, 0.6);
      }
      // She fired rockets as well, so that those in the boats would know.
      const { rescue } = file;
      const long = ROCKET * Math.max(1, this.#pace);
      const since = rescue ? t - (rescue.flare ?? rescue.t - 5000) - 420 : -1;
      const s = ((since % 1200) + 1200) % 1200;
      if (rescue && since > 0 && t < rescue.t - 300 && s < long)
        this.#burst(add(other.p, [0, 0, 20]), s / long, 150, COLD, wall);
    }
    const rocket = this.#rocket(t);
    if (rocket)
      this.#burst(
        [rocket.at[0], rocket.at[1], 0],
        rocket.s,
        rocket.high,
        [1, 0.97, 0.9],
        wall,
        true,
      );

    // Green light from the boat of the officer who had taken flares with him.
    const { rescue } = file;
    const first = boats.find(
      ({ boat }) => boat.rescued?.t != null && boat.rescued.t <= (rescue?.t ?? 0) + 400,
    );
    if (rescue?.flare && first?.state === 'water' && t > rescue.flare - 700 && t < rescue.t) {
      const s = ((t - rescue.flare + 700) % 700) / 700;
      const much = Math.min(1, s * 14, Math.max(0, (0.42 - s) * 14));
      if (much > 0) {
        const at = add(first.p, [0.4, 0.3, 2.3]);
        const flicker = 0.75 + 0.25 * Math.sin(wall * 31) * Math.sin(wall * 17);
        sparks.add(at, 0.9, [2 * much * flicker, 22 * much * flicker, 7 * much * flicker], 3);
        sparks.add(at, 16, [0.02 * much, 0.3 * much * flicker, 0.09 * much], 3);
      }
    }

    sparks.steam();
    this.#clouds(t, wall, light, camera);
  }

  /** A rocket: a thread of light, a flash, and stars that fall slowly. */
  #burst(
    from: Vec,
    s: number,
    high: number,
    color: readonly number[],
    wall: number,
    whole = false,
  ): void {
    const sparks = this.#sparks;
    const split = 0.24;
    const top: Vec = [
      from[0],
      from[1],
      whole ? high : from[2] + high * (1 - (1 - Math.min(1, s / split)) ** 2),
    ];
    if (s < split) {
      for (let i = 0; i < 26; i++) {
        const back = (i / 26) ** 1.3;
        const at: Vec = [
          top[0] + chance(i) * 0.4,
          top[1],
          Math.max(from[2] + 14, top[2] - back * 46),
        ];
        sparks.add(
          at,
          0.5,
          color.map((c) => c * 7 * (1 - back) ** 2),
          1.5,
        );
      }
      return;
    }
    const since = s - split;
    const out = Math.max(0, 1 - since / 0.72);
    if (since < 0.09)
      sparks.add(
        top,
        60,
        color.map((c) => c * 0.9 * (1 - since / 0.09)),
        3,
      );
    for (let i = 0; i < 46; i++) {
      const z = 2 * chance(i + 7) - 1;
      const a = chance(i + 17) * Math.PI * 2;
      const r = Math.sqrt(1 - z * z);
      const wide = 34 * (1 - Math.exp(-since * 9)) * (0.6 + 0.4 * chance(i + 27));
      const fall = 62 * since * since + 14 * since;
      const at: Vec = [
        top[0] + Math.cos(a) * r * wide,
        top[1] + Math.sin(a) * r * wide,
        top[2] + z * wide - fall,
      ];
      const twinkle = 0.7 + 0.3 * Math.sin(wall * 19 + i * 3.7);
      sparks.add(
        at,
        0.7,
        color.map((c) => c * 6.5 * out ** 1.5 * twinkle),
        1.7,
      );
    }
  }

  /** Steam from the pipes at the funnels, smoke while she sailed, and from the other ship. */
  #clouds(t: number, wall: number, light: Light, camera: Camera): void {
    const { steam } = this.file;
    const day = Math.max(0, Math.min(1, (light.height + 14) / 18));
    const puffs: { p: Vec; size: number; color: number[]; thick: number; far: number }[] = [];
    const plume = (
      top: Vec,
      wind: Vec,
      many: number,
      rise: number,
      color: readonly number[],
      long: number,
    ) => {
      for (let i = 0; i < many; i++) {
        const s = (((i / many + wall / long) % 1) + 1) % 1;
        const seed = Math.floor(i / many + wall / long) * 31 + i;
        const wide = 3 + 16 * s ** 0.8;
        const p: Vec = [
          top[0] + wind[0] * s * long + (chance(seed) - 0.5) * wide * 0.7,
          top[1] + wind[1] * s * long + (chance(seed + 9) - 0.5) * wide * 0.7,
          top[2] + rise * (1 - Math.exp(-s * 2.4)),
        ];
        const much = Math.min(1, s * 16) * (1 - s) ** 1.7;
        puffs.push({
          p,
          size: wide,
          color: color.map((c) => c * much),
          thick: 0.17 * much,
          far: len(sub(p, camera.eye)),
        });
      }
    };
    const pieces = this.#motion.pieces(t);
    const speed = this.#motion.speed(t);
    const h = (this.#motion.heading(t) * Math.PI) / 180;
    const back: Vec = [-Math.sin(h) * speed, -Math.cos(h) * speed, 0];
    const [piece] = pieces;
    const top = (i: number) =>
      this.#motion.onBoard(
        piece as Piece,
        (FUNNELS[i] ?? 0) + (FUNNEL_TOP - DECK.boat) * RAKE - 4,
        0,
        FUNNEL_TOP,
      );
    if (steam && t > steam[0] && t < steam[1] + 60 && pieces.length === 1) {
      const much = Math.min(1, (t - steam[0]) / 60, (steam[1] + 60 - t) / 120);
      const c = 0.036 * much;
      for (const i of [0, 1, 2]) plume(top(i), [0.5, 0.3, 0], 84, 62, [c * 1.25, c, c * 0.82], 6.5);
    }
    if (speed > 1)
      for (const i of [0, 1, 2]) plume(top(i), back, 26, 17, [0.0016, 0.0016, 0.002], 13);
    const other = this.#other(t);
    if (other) {
      const c = 0.0016 + 0.03 * day;
      plume(
        add(other.p, outward(other.axes, [-73, 0, 37])),
        [-1.4, 0.7, 0],
        40,
        34,
        [c, c, c * 1.05],
        24,
      );
    }
    puffs.sort((a, b) => b.far - a.far);
    for (const { p, size, color, thick } of puffs) this.#sparks.add(p, size, color, thick);
  }

  // Names --------------------------------------------------------------------

  #name(t: number, camera: Camera, locale: Locale, [width, height]: [number, number]): void {
    const { file } = this;
    const text = (name: { en: string; de?: string }) => name[locale] ?? name.en;
    const names: Name[] = [];
    const other = this.#other(t);
    const scale = height / 2 / TAN;
    if (other && file.rescue && len(sub(other.p, camera.eye)) < 9000)
      names.push({
        id: 'rescue',
        text: text(file.rescue.name),
        kind: 'ship',
        at: add(other.p, outward(other.axes, [-file.rescue.length / 2, 0, 46])),
        lift: 12,
      });
    const pieces = this.#motion.pieces(t);
    const near = [...this.#fleet.boats(t)]
      .filter(({ state }) => state !== 'deck')
      .map((afloat) => ({ ...afloat, far: len(sub(afloat.p, camera.eye)) }))
      .filter(({ p, far }) => far < 430 && !pieces.some((piece) => behind(piece, camera.eye, p)))
      .sort((a, b) => a.far - b.far);
    for (const { boat, p, far } of near)
      names.push({
        id: boat.id,
        text: `${locale === 'de' ? 'Boot' : 'Boat'} ${boat.id.toUpperCase()}`,
        kind: 'thing',
        at: p,
        lift: 13 + (2.4 / far) * scale,
      });
    this.#names.draw(names, camera, [width, height], this.#light);
  }
}

/** The place on the ship from which most of its light comes. */
function nearest(pieces: Piece[], p: Vec): Vec {
  let best: Vec = [0, 0, -1e6];
  for (const { p: bow, axes, from, to } of pieces) {
    const along = -dot(sub(p, bow), axes[0]);
    const x = Math.max(from + 12, Math.min(to - 12, along));
    const at = add(bow, outward(axes, [-x, 0, 12]));
    if (len(sub(at, p)) < len(sub(best, p))) best = at;
  }
  return best;
}

/** Whether a piece of the ship stands between the eye and a place. It counts as a box. */
function behind(piece: Piece, eye: Vec, p: Vec): boolean {
  const from = inward(piece.axes, sub(eye, piece.p));
  const way = sub(inward(piece.axes, sub(p, piece.p)), from);
  let [near, far] = [0, 0.985];
  for (const [i, [low, high]] of [
    [-piece.to + 5, -piece.from - 12],
    [-11, 11],
    [-10, DECK.boat],
  ].entries()) {
    const [o, d] = [from[i] ?? 0, way[i] || 1e-9];
    const [a, b] = [((low ?? 0) - o) / d, ((high ?? 0) - o) / d];
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
  }
  return near < far;
}
