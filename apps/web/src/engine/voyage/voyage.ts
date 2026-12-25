import type { Instant, Locale } from '@atlas/chronology';
import type { Form, VoyageFile } from '@atlas/format';
import type { Observable } from '../emitter.ts';
import { flat } from '../gl.ts';
import type { Frame } from '../layer.ts';
import { Quality } from '../quality.ts';
import { type Camera, cameraOf, hidden, type Pose, project, TAN } from './camera.ts';
import {
  Director,
  local,
  type Part,
  QUICK,
  type Room,
  type Shot,
  whereabouts,
} from './director.ts';
import { DECK, NOSE, type Shape, TOP } from './forms.ts';
import { type Body, Globes } from './globes.ts';
import { type Glow, Glows } from './glows.ts';
import { type Item, Models, metres } from './models.ts';
import {
  type Axes,
  add,
  beside,
  cross,
  dot,
  type Home,
  inward,
  len,
  mul,
  Space,
  type Spot,
  sub,
  unit,
  type Vec,
} from './space.ts';
import { secondsOf } from './time.ts';
import { Trails } from './trails.ts';

/** What the instruments show. */
export interface Flight {
  /** Seconds since the start. */
  t: number;
  part: number;
  craft: string;
  /** Kilometres above the ground, and to the ground of both bodies. */
  height: number;
  earth: number;
  moon: number;
  /** Kilometres per second. */
  speed: number;
  /** Whether height and speed belong to the Moon. */
  lunar: boolean;
}

export interface Inset {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

const COLORS = [
  [0.6, 0.79, 1],
  [1, 0.8, 0.45],
] as const;
/** Seconds between two shots, and until the picture has come out of the dark. */
const TURN = 1.6;
const VEIL = 0.7;
const DAY = 86_400;

interface Label {
  id: string;
  text: string;
  kind: 'ship' | 'person' | 'thing' | 'place' | 'body';
  at: Vec;
  /** Pixels above the place. */
  lift: number;
}

/**
 * A journey that leaves the map: from the ground of one body to the ground of another, with one
 * camera. It has a canvas of its own above the map, because the map knows nothing but the Earth.
 */
export class Voyage {
  readonly file: VoyageFile;
  readonly director: Director;
  readonly flight: Observable<Flight | null>;
  /** What happened, with the second it happened in. */
  readonly log: { t: number; text: VoyageFile['voyage']['log'][number]['text'] }[];
  readonly element: HTMLDivElement;

  readonly #space: Space;
  readonly #canvas: HTMLCanvasElement;
  readonly #gl: WebGL2RenderingContext;
  readonly #globes: Globes;
  readonly #trails: Trails;
  readonly #models: Models;
  readonly #glows: Glows;
  readonly #quality = new Quality(window.devicePixelRatio, 0.6);
  readonly #labels = new Map<string, HTMLElement>();
  readonly #loaded = { earth: false, moon: false };
  #aboard = false;
  /** How much of the voyage covers the map, and how far its picture has come out of the dark. */
  #cover = 0;
  #light = 0;
  #last: { t: number; part: Part; pace: number } | null = null;
  #turn: { part: Part; pace: number; left: number } | null = null;
  #pace = 0;
  /** The pace that a story is going to have, before its time begins to run. */
  #expected: number | null = null;
  /** What the visitor changed about the shot by hand. */
  #hand = { yaw: 0, pitch: 0, zoom: 1, rest: true };
  #pointers = new Map<number, [number, number]>();

  constructor(parent: HTMLElement, file: VoyageFile, flight: Observable<Flight | null>) {
    this.file = file;
    this.flight = flight;
    this.log = file.voyage.log.map(({ t, text }) => ({ t: secondsOf(t), text }));
    this.#space = new Space(file);
    this.director = new Director(this.#space);
    this.element = document.createElement('div');
    this.element.className = 'voyage';
    this.#canvas = document.createElement('canvas');
    this.element.append(this.#canvas);
    parent.append(this.element);
    const gl = this.#canvas.getContext('webgl2', {
      antialias: true,
      stencil: true,
      depth: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    if (!gl) throw new Error('No second WebGL context');
    this.#gl = gl;
    this.#globes = new Globes(gl, file);
    this.#trails = new Trails(gl, this.#space);
    this.#models = new Models(gl);
    this.#glows = new Glows(gl);
    this.#footprints();
    this.#listen();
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

  // Coming and going ---------------------------------------------------------

  get aboard(): boolean {
    return this.#aboard;
  }
  /** Nothing of the map can be seen. */
  get covers(): boolean {
    return this.#cover === 1;
  }
  get visible(): boolean {
    return this.#cover > 0;
  }

  board(pace?: number): void {
    this.#expected = pace ?? null;
    if (this.#aboard) return;
    this.#aboard = true;
    this.#last = null;
    this.#light = 0;
    this.#rest();
    this.element.dataset.aboard = '';
    for (const body of ['earth', 'moon'] as const)
      if (!this.#loaded[body])
        void this.#globes
          .load(body)
          .then(() => {
            this.#loaded[body] = true;
          })
          .catch((error: unknown) => console.warn(error));
  }
  leave(): void {
    this.#aboard = false;
    delete this.element.dataset.aboard;
    this.flight.set(null);
  }
  /** Forgets what the hand has turned. */
  #rest(): void {
    this.#hand = { yaw: 0, pitch: 0, zoom: 1, rest: true };
  }

  // Drawing ------------------------------------------------------------------

  /** Draws one frame. `elapsed` is the true time since the last one, for judging the device. */
  update(frame: Frame, elapsed: number, inset: Inset, locale: Locale): void {
    const { dt, still } = frame;
    const step = still ? 1 : dt / 0.6;
    this.#cover = Math.max(0, Math.min(1, this.#cover + (this.#aboard ? step : -step)));
    this.element.style.opacity = String(this.#cover);
    if (!this.visible) return;

    const t = Math.max(0, Math.min(this.#space.length, this.seconds(frame.now)));
    const size = this.#resize(elapsed, frame.speed > 0 || this.#pointers.size > 0);
    const { clientWidth: width, clientHeight: height } = this.element;
    const room: Room = {
      aspect: width / height,
      wide: Math.max(0.3, (width - inset.left - inset.right) / width),
      high: Math.max(0.3, (height - inset.top - inset.bottom) / height),
    };
    const { memory, ...rest } = this.#direct(t, frame, room);
    const pose = this.#byHand(rest.pose, t, dt);
    const camera = cameraOf(pose, room.aspect, [
      (inset.left - inset.right) / width,
      (inset.bottom - inset.top) / height,
    ]);

    const world = this.#world(camera.home, t);
    const close = world.bodies.reduce((a, b) =>
      len(sub(camera.eye, a.center)) / a.radius < len(sub(camera.eye, b.center)) / b.radius ? a : b,
    );
    this.#light = this.#loaded[close.what] ? Math.min(1, this.#light + (still ? 1 : dt / VEIL)) : 0;
    this.#paint(t, frame, camera, world, memory, size);
    this.#name(t, camera, world, locale, [width, height]);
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

  /** The shot of this moment, on its way from the one before. */
  #direct(t: number, { dt, speed, still }: Frame, room: Room): Shot {
    const { director } = this;
    const part = director.part(t);
    // While time stands still, the picture stays as it was.
    if (speed > 0) this.#pace = speed * DAY;
    else if (!this.#last || Math.abs(this.#last.t - t) > 60)
      this.#pace = this.#expected ?? part.pace;
    const pace = this.#pace;
    const last = this.#last;
    const quick = (p: number) => p >= QUICK;
    if (last) {
      const jump = Math.abs(t - last.t) > Math.max(90, pace * dt * 5);
      if (jump) {
        this.#turn = null;
        this.#light = Math.min(this.#light, 0.0);
        this.#rest();
      } else if (last.part !== part || quick(last.pace) !== quick(pace)) {
        this.#turn = still ? null : { part: last.part, pace: last.pace, left: 1 };
        this.#hand.rest = true;
      }
    }
    this.#last = { t, part, pace };
    const shot = director.shot(t, pace, room);
    const turn = this.#turn;
    if (!turn) return shot;
    turn.left -= dt / TURN;
    if (turn.left <= 0) {
      this.#turn = null;
      return shot;
    }
    return director.turned(t, turn, { pace, part }, room, 1 - turn.left);
  }

  #byHand(pose: Pose, t: number, dt: number): Pose {
    const hand = this.#hand;
    if (hand.rest) {
      const k = Math.exp(-dt * 3.4);
      hand.yaw *= k;
      hand.pitch *= k;
      hand.zoom **= k;
    }
    if (hand.yaw === 0 && hand.pitch === 0 && hand.zoom === 1) return this.#aboveGround(pose, t);
    // Close to the ground the view turns around the plumb line, elsewhere around its own middle.
    const { center } = pose.home === 'moon' ? { center: ZERO } : this.#nearest(pose.target, t);
    const plumb = unit(sub(pose.target, center));
    const standing = dot(beside(plumb, pose.back), pose.up) > 0.999 * len(beside(plumb, pose.back));
    const axis = standing ? plumb : pose.up;
    const lift = Math.asin(Math.max(-1, Math.min(1, dot(pose.back, axis))));
    const flatwards = unit(beside(pose.back, axis));
    const pitch = Math.max(standing ? -0.05 : -1.45, Math.min(1.5, lift + hand.pitch));
    const turned = add(
      mul(flatwards, Math.cos(hand.yaw)),
      mul(cross(axis, flatwards), Math.sin(hand.yaw)),
    );
    const back = add(mul(turned, Math.cos(pitch)), mul(axis, Math.sin(pitch)));
    return this.#aboveGround(
      { ...pose, back, up: unit(beside(axis, back)), far: pose.far * hand.zoom },
      t,
    );
  }
  #nearest(p: Vec, t: number): { center: Vec } {
    const moon = this.#space.moon(t);
    return { center: len(sub(p, moon)) < len(p) ? moon : ZERO };
  }

  /** Nobody looks from below the ground. */
  #aboveGround(pose: Pose, t: number): Pose {
    const { bodies } = this.#world(pose.home, t);
    const eye = add(pose.target, mul(pose.back, pose.far));
    for (const { center, radius } of bodies) {
      const from = sub(eye, center);
      const least = radius + Math.min(0.0016, pose.far * 0.06);
      if (len(from) >= least) continue;
      const lifted = sub(add(center, mul(unit(from), least)), pose.target);
      const back = unit(lifted);
      return { ...pose, back, up: unit(beside(pose.up, back)), far: len(lifted) };
    }
    return pose;
  }

  #world(home: Home, t: number): World {
    const space = this.#space;
    const turn = (v: Vec) => space.turn(v, 'sky', home, t);
    const earthAxes = space.earthAxes(t).map(turn) as Axes;
    const moonAxes: Axes =
      home === 'moon'
        ? [
            [1, 0, 0],
            [0, 1, 0],
            [0, 0, 1],
          ]
        : space.moonAxes(t);
    const earth: Body = {
      what: 'earth',
      center: space.move([0, 0, 0], 'sky', home, t),
      radius: 6371,
      axes: earthAxes,
    };
    const moon: Body = {
      what: 'moon',
      center: space.move([0, 0, 0], 'moon', home, t),
      radius: this.file.radius,
      axes: moonAxes,
    };
    return { bodies: [earth, moon], earth, moon, sun: turn(space.sun(t)) };
  }

  #paint(
    t: number,
    frame: Frame,
    camera: Camera,
    world: World,
    memory: Shot['memory'],
    size: [number, number],
  ): void {
    const gl = this.#gl;
    const { bodies, moon, earth, sun } = world;
    const fade = this.#light * this.#light * (3 - 2 * this.#light);
    // Below the eye the Earth is as thick as its latitude says.
    earth.radius = this.#space.earthRadius(
      this.#space.turn(sub(camera.eye, earth.center), camera.home, 'sky', t),
      t,
    );
    gl.viewport(0, 0, ...size);
    flat(gl);
    gl.stencilMask(255);
    gl.depthMask(true);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    gl.depthMask(false);

    const glows: Glow[] = [];
    const sunAt = add(camera.eye, mul(sun, 1e6));
    const pixel = size[1] / 2 / TAN;
    if (!bodies.some(({ center, radius }) => hidden(camera, sunAt, center, radius))) {
      const at = project(camera, sunAt);
      // Half a degree wide, and surrounded by the glare in the lens.
      const disc = 0.00465 * pixel;
      if (at.ahead > 0 && Math.abs(at.x) < 2 && Math.abs(at.y) < 2)
        this.#glows.draw(
          [
            {
              at: [(at.x * size[0]) / 2, (at.y * size[1]) / 2],
              wide: disc * 26,
              core: 1 / 26,
              color: [1, 0.95, 0.86],
              much: fade,
            },
          ],
          size,
          frame.wall,
        );
    }

    const dust = this.#dust(t);
    const far = [...bodies].sort(
      (a, b) => len(sub(b.center, camera.eye)) - len(sub(a.center, camera.eye)),
    );
    for (const body of far) this.#globes.draw(body, camera, sun, dust, frame.wall, fade);

    const ratio = size[0] / Math.max(1, this.element.clientWidth);
    // Close to the Earth its ground turns below the sky, and the way is told over the ground.
    const { what } = this.director.part(t);
    const grounded = camera.home === 'sky' && (what === 'launch' || what === 'entry');
    const axes = this.#space.earthAxes(t);
    const seen = grounded
      ? {
          ...camera,
          home: 'ground' as const,
          eye: inward(axes, camera.eye),
          axes: camera.axes.map((axis) => inward(axes, axis)) as Axes,
        }
      : camera;
    const balls = grounded
      ? bodies.map((body) => ({ ...body, center: inward(axes, body.center) }))
      : bodies;
    for (const [i, { id }] of this.file.crafts.entries())
      this.#trails.draw(id, seen, t, memory, COLORS[i] ?? COLORS[0], balls, {
        width: 1.7 * ratio,
        fade,
        size,
      });
    const { items, lights } = this.#things(t, camera, world);
    const near = len(sub(camera.eye, this.file.site.p as Vec));
    if (camera.home === 'moon' && near < 0.5)
      for (const i of this.file.voyage.walks.keys())
        this.#trails.draw(`walk-${i}`, camera, t, { back: 1e6, forth: 0.01 }, DARK, bodies, {
          width: Math.max(1.5, Math.min(9, (0.0003 / near) * pixel)),
          fade: fade * 0.4,
          size,
        });
    const nearMoon = len(sub(camera.eye, moon.center)) < moon.radius * 1.2;
    const home = nearMoon ? moon : earth;
    const above = sub(camera.eye, earth.center);
    // The blue sky lights from all sides, as long as it is day.
    const air =
      Math.exp(-(len(above) - earth.radius) / 11) *
      Math.max(0.4, Math.min(1, dot(unit(above), sun) * 3 + 0.6));
    this.#models.draw(items, camera, {
      sun,
      up: unit(sub(camera.eye, home.center)),
      soft: nearMoon ? 0.3 : 0.12 + air * 0.45,
      fade,
    });
    for (const light of lights) {
      const { p, color, size: tall } = light;
      if (bodies.some(({ center, radius }) => hidden(camera, p, center, radius * 0.9999))) continue;
      const at = project(camera, p);
      if (at.ahead <= 0) continue;
      const wide = (tall / 1000 / at.ahead) * pixel;
      const much = Math.max(0, Math.min(1, 1.6 - wide / (9 * ratio)));
      if (much > 0)
        glows.push({
          at: [(at.x * size[0]) / 2, (at.y * size[1]) / 2],
          wide: 13 * ratio,
          core: 0.2,
          color,
          much: much * fade,
        });
    }
    glows.push(...this.#flames(t, camera, size, pixel, fade));
    this.#glows.draw(glows, size, frame.wall);
  }

  // What there is ------------------------------------------------------------

  /** `null` as long as it is packed away inside of another ship. */
  #form(craft: VoyageFile['crafts'][number], t: number): Form | null {
    return craft.forms.findLast((f) => t >= secondsOf(f.t))?.form ?? null;
  }

  /** Where a ship is and how it is turned, in the axes of the camera. */
  #placed(
    index: number,
    t: number,
    home: Home,
  ): { spot: Spot; p: Vec; axes: Axes; form: Form } | null {
    const craft = this.file.crafts[index];
    const spot = craft && this.#space.craft(craft.id, t);
    if (!craft || !spot) return null;
    const form = this.#form(craft, t);
    if (!form) return null;
    let { p } = spot;
    let axes: Axes;
    if (form.startsWith('lander')) {
      const joined = spot.beside !== null;
      const ship = joined ? this.#placed(0, t, spot.home) : null;
      if (ship) {
        // Roof to roof with the capsule.
        const [front, , nose] = ship.axes;
        const roof = mul(nose, -1);
        p = add(ship.p, mul(nose, (NOSE + TOP - 0.6) / 1000));
        axes = [front, cross(roof, front), roof];
      } else axes = this.#lander(spot, t);
    } else axes = this.#ship(spot, t, form);
    const space = this.#space;
    return {
      spot,
      form,
      p: space.move(p, spot.home, home, t),
      axes: axes.map((axis) => space.turn(axis, spot.home, home, t)) as Axes,
    };
  }

  #ship(spot: Spot, t: number, form: Form): Axes {
    const { up, ahead, right } = local(spot, this.#space, t);
    let nose = ahead;
    if (form.startsWith('rocket') && t < 9000) {
      const spin = cross(this.#space.earthAxes(t)[2], spot.p);
      const over = sub(spot.v, mul(spin, this.file.earth.spin));
      // The rocket first stands and then points along its way.
      nose = unit(add(mul(up, Math.max(0, 0.12 - len(over)) * 4), over));
    } else if (spot.home === 'sky' && spot.beside === null) nose = unit(spot.v);
    if (form === 'capsule') nose = mul(nose, -1);
    if (form === 'capsule-chutes') nose = up;
    const front =
      Math.abs(dot(nose, up)) > 0.98 ? unit(beside(right, nose)) : unit(beside(up, nose));
    return [front, cross(nose, front), nose];
  }

  /** The lander flies with its engine ahead and slowly stands up. */
  #lander(spot: Spot, t: number): Axes {
    const { site, voyage } = this.file;
    const { up, ahead: way } = local(spot, this.#space, t);
    const [east, north] = [site.east, site.north] as [Vec, Vec];
    const a = (voyage.site.facing * Math.PI) / 180;
    const door = unit(beside(add(mul(east, Math.sin(a)), mul(north, Math.cos(a))), up));
    const close = len(sub(spot.p, site.p as Vec)) < 12;
    const ahead = close ? door : way;
    const rising = this.director.part(t).what === 'ascent' || this.director.part(t).what === 'meet';
    const tilt = ((spot.tilt ?? (spot.still ? 0 : 90)) * Math.PI) / 180;
    const lean = Math.sin(tilt) * (rising ? 1 : -1);
    const roof = add(mul(up, Math.cos(tilt)), mul(ahead, lean));
    const upwards = add(mul(ahead, Math.cos(tilt)), mul(up, -lean));
    // At first the windows look down. Then it turns over, so that the radar sees the ground.
    const over = Math.max(0, Math.min(1, (t - WINDOWS_UP) / 40));
    const roll = rising || close ? 0 : Math.PI * (1 - over);
    const left = cross(roof, upwards);
    const front = unit(add(mul(upwards, Math.cos(roll)), mul(left, Math.sin(roll))));
    return [front, cross(roof, front), roof];
  }

  #things(
    t: number,
    camera: Camera,
    { moon, earth, sun }: World,
  ): { items: Item[]; lights: Beacon[] } {
    const items: Item[] = [];
    const lights: Beacon[] = [];
    const reach = 25;
    const { file } = this;
    for (const i of file.crafts.keys()) {
      const placed = this.#placed(i, t, camera.home);
      if (!placed) continue;
      const { p, axes, form, spot } = placed;
      const size = form === 'rocket' ? 110 : form.startsWith('rocket') ? 50 : 9;
      if (spot.beside === null || i === 0) lights.push({ p, color: COLORS[i] ?? COLORS[0], size });
      if (len(sub(p, camera.eye)) > reach) continue;
      const high = len(sub(p, moon.center)) - moon.radius;
      const shades = spot.beside === null && high < 0.6;
      items.push({
        shape: form,
        at: metres(p, camera.eye),
        axes,
        high: shades ? high * 1000 : null,
        lit: daylight(p, sun, high < 5000 ? moon : earth),
        swing: 0,
      });
    }
    // The site only counts once it can be seen from close by.
    if (camera.home !== 'moon' || len(sub(camera.eye, file.site.p as Vec)) > 3)
      return { items, lights };
    const [p, east, north] = [file.site.p, file.site.east, file.site.north] as [Vec, Vec, Vec];
    const up = unit(p);
    const put = (shape: Shape, [e, n]: readonly [number, number], front: Vec, swing = 0) => {
      const place = add(p, add(mul(east, e / 1000), mul(north, n / 1000)));
      const ahead = unit(beside(front, up));
      items.push({
        shape,
        at: metres(place, camera.eye),
        axes: [ahead, cross(up, ahead), up],
        high: 0,
        lit:
          shape === 'stage'
            ? 1
            : this.#sunny([e, n], [dot(sun, east), dot(sun, north), dot(sun, up)], t),
        swing,
      });
    };
    const flatwards = ([e, n]: readonly [number, number]): Vec => add(mul(east, e), mul(north, n));
    const a = (file.voyage.site.facing * Math.PI) / 180;
    for (const { what, at, t: from, until } of file.voyage.things) {
      if (what === 'crater' || t < secondsOf(from) || (until && t > secondsOf(until))) continue;
      const front =
        what === 'stage'
          ? flatwards([Math.sin(a), Math.cos(a)])
          : what === 'camera'
            ? flatwards([-at[0], -at[1]])
            : what === 'flag'
              ? flatwards([-0.5, 0.86])
              : what === 'instrument'
                ? flatwards([0, 1])
                : flatwards([1, 0.05]);
      put(what, at, front);
    }
    for (const { path } of file.voyage.walks) {
      const spot = whereabouts(path, t);
      const last = path.at(-1);
      if (!spot || !last) continue;
      const [x, y] = spot.way;
      put(
        'person',
        spot.at,
        flatwards(Math.hypot(x, y) > 0.1 ? [x, y] : [1, 0]),
        spot.speed > 0 ? spot.gone * 4.2 : 0,
      );
    }
    return { items, lights };
  }

  /** How much sun reaches somebody next to the lander: its shadow is 25 metres long. */
  #sunny([e, n]: readonly [number, number], [x, y, z]: Vec, t: number): number {
    const flat_ = Math.hypot(x, y);
    const [dx, dy] = [x / flat_, y / flat_];
    // Along the way to the Sun: how far aside and how high does the light pass the lander?
    const along = -(e * dx + n * dy);
    if (along < 0) return 1;
    const aside = Math.abs(e * dy - n * dx);
    const high = 1 + (along * z) / flat_;
    const tall = t < secondsOf('124:22:00') ? 6.3 : DECK;
    const inside = Math.min((2.3 - aside) / 0.4, (tall - high) / 0.4);
    return 1 - Math.max(0, Math.min(1, inside));
  }

  #dust(t: number): { much: number; east: number; north: number } {
    const { what } = this.director.part(t);
    const none = { much: 0, east: 0, north: 0 };
    if (what !== 'descent' && what !== 'ascent' && what !== 'ground') return none;
    const spot = this.#space.craft('eagle', t);
    if (spot?.home !== 'moon') return none;
    const { site, radius } = this.file;
    const off = sub(spot.p, site.p as Vec);
    const high = (len(spot.p) - radius) * 1000;
    // Without air it falls as soon as the engine is off.
    const since = t - this.director.part(t).start;
    const much =
      what === 'descent'
        ? Math.max(0, 1 - high / 42) ** 1.2
        : what === 'ascent'
          ? Math.max(0, 1 - since / 7)
          : Math.max(0, 1 - since / 2.5);
    return {
      much: spot.still && what === 'ascent' && since < 0 ? 0 : much,
      east: dot(off, site.east as Vec) * 1000,
      north: dot(off, site.north as Vec) * 1000,
    };
  }

  #flames(t: number, camera: Camera, size: [number, number], pixel: number, fade: number): Glow[] {
    const { what } = this.director.part(t);
    const glows: Glow[] = [];
    const flame = (
      index: number,
      from: number,
      length: number,
      wide: number,
      color: readonly number[],
      much: number,
    ) => {
      const placed = this.#placed(index, t, camera.home);
      if (!placed || much <= 0) return;
      const roof = placed.axes[2];
      const a = project(camera, add(placed.p, mul(roof, from / 1000)));
      const b = project(camera, add(placed.p, mul(roof, (from - length) / 1000)));
      if (a.ahead <= 0 || b.ahead <= 0) return;
      const at = ({ x, y }: { x: number; y: number }): [number, number] => [
        (x * size[0]) / 2,
        (y * size[1]) / 2,
      ];
      const width = (wide / 1000 / Math.min(a.ahead, b.ahead)) * pixel;
      // Smaller than a few pixels the light of the ship tells enough.
      if (width < 1.5) return;
      glows.push({ at: at(a), to: at(b), wide: width, color, much: much * fade });
    };
    if (what === 'launch') {
      const first = t < 161.6;
      // The thinner the air, the wider the fire.
      const thin = Math.min(1, t / 130);
      if (first) flame(0, -3, 70 + 160 * thin, 8 + 26 * thin * thin, [1, 0.62, 0.26], 1);
      else flame(0, -2, 46, 11, [0.72, 0.82, 1], 0.3);
    } else if (what === 'descent') flame(1, 0.6, 9, 1.9, [0.86, 0.9, 1], 0.3);
    else if (what === 'ascent')
      flame(1, 3.2, 7, 1.5, [0.9, 0.9, 1], t < secondsOf('124:29:15') ? 0.3 : 0);
    else if (what === 'depart') {
      const low = this.#space.craft('columbia', t)?.home === 'sky' && t < 20_000;
      flame(0, low ? -1.5 : -7.5, low ? 26 : 13, low ? 6 : 2.6, [0.75, 0.84, 1], 0.3);
    } else if (what === 'entry') {
      const spot = this.#space.craft('columbia', t);
      const speed = spot ? len(spot.v) : 0;
      const high = this.#space.distances('columbia', t)?.height ?? 999;
      const hot =
        Math.max(0, Math.min(1, (125 - high) / 35)) * Math.max(0, Math.min(1, (speed - 2.5) / 3));
      // The heat stands before the blunt end, and the glow trails behind the tip.
      flame(0, -0.9, -30, 4.6, [1, 0.5, 0.2], hot);
    }
    return glows;
  }

  #footprints(): void {
    const { site, voyage } = this.file;
    const [p, east, north] = [site.p, site.east, site.north] as [Vec, Vec, Vec];
    for (const [i, { path }] of voyage.walks.entries()) {
      const points: { p: Vec; t: number }[] = [];
      for (const [k, b] of path.entries()) {
        const a = path[k - 1];
        if (!a) continue;
        const [t0, t1] = [secondsOf(a.t), secondsOf(b.t)];
        for (let s = k === 1 ? 0 : 0.125; s <= 1; s += 0.125) {
          const t = t0 + (t1 - t0) * s;
          const at = whereabouts(path, t);
          if (at)
            points.push({
              p: add(p, add(mul(east, at.at[0] / 1000), mul(north, at.at[1] / 1000))),
              t,
            });
        }
      }
      this.#trails.add(`walk-${i}`, 'moon', points);
    }
  }

  // Names --------------------------------------------------------------------

  #name(
    t: number,
    camera: Camera,
    world: World,
    locale: Locale,
    [width, height]: [number, number],
  ): void {
    const { file } = this;
    const text = (name: { en: string; de?: string }) => name[locale] ?? name.en;
    const labels: Label[] = [];
    for (const [i, craft] of file.crafts.entries()) {
      const placed = this.#placed(i, t, camera.home);
      if (!placed || (placed.spot.beside !== null && i > 0)) continue;
      const far = len(sub(placed.p, camera.eye));
      const form = placed.form;
      const tall =
        form === 'rocket'
          ? 115
          : form.startsWith('lander')
            ? 8.6
            : form.startsWith('rocket')
              ? 60
              : 5;
      const up = Math.min(height * 0.8, ((tall / 1000 / far) * height) / 2 / TAN);
      // From above the roof is not the highest point of the picture.
      labels.push({
        id: craft.id,
        text: text(craft.name),
        kind: 'ship',
        at: placed.p,
        lift: Math.max(16, up + 14),
      });
    }
    const near =
      camera.home === 'moon' ? len(sub(camera.eye, file.site.p as Vec)) : Number.POSITIVE_INFINITY;
    const [p, east, north] = [file.site.p, file.site.east, file.site.north] as [Vec, Vec, Vec];
    const site = (at: readonly [number, number], high = 0): Vec =>
      add(
        mul(unit(p), len(p) + high / 1000),
        add(mul(east, at[0] / 1000), mul(north, at[1] / 1000)),
      );
    const scale = height / 2 / TAN;
    if (near < 0.25) {
      for (const [i, { who, path }] of file.voyage.walks.entries()) {
        const spot = whereabouts(path, t);
        if (spot)
          labels.push({
            id: `walk-${i}`,
            text: text(who),
            kind: 'person',
            at: site(spot.at, 1.9),
            lift: 12,
          });
      }
      for (const thing of file.voyage.things) {
        if (
          thing.what === 'stage' ||
          t < secondsOf(thing.t) ||
          (thing.until && t > secondsOf(thing.until))
        )
          continue;
        labels.push({
          id: thing.name.en,
          text: text(thing.name),
          kind: 'thing',
          at: site(thing.at),
          lift: -13,
        });
      }
    } else if (near > 1.2 && near < 9000)
      labels.push({
        id: 'site',
        text: text(file.voyage.site.name),
        kind: 'place',
        at: p,
        lift: 14,
      });
    for (const { what, center, radius } of world.bodies) {
      const wide = (radius / len(sub(center, camera.eye))) * scale;
      if (wide > 60) continue;
      const name = { earth: { de: 'Erde', en: 'Earth' }, moon: { de: 'Mond', en: 'Moon' } }[what];
      labels.push({ id: what, text: name[locale], kind: 'body', at: center, lift: -wide - 13 });
    }

    const taken: [number, number, number, number][] = [];
    const shown = new Set<string>();
    for (const { id, text: words, kind, at, lift } of labels) {
      const blocked =
        kind !== 'body' &&
        world.bodies.some(({ center, radius }) => hidden(camera, at, center, radius * 0.9999));
      const { x, y, ahead } = project(camera, at);
      if (blocked || ahead <= 0 || Math.abs(x) > 1.02 || Math.abs(y) > 1.02) continue;
      const px = ((x + 1) / 2) * width;
      const py = ((1 - y) / 2) * height - lift;
      const half = words.length * 3.7 + 8;
      const box: [number, number, number, number] = [px - half, py - 9, px + half, py + 9];
      if (taken.some((o) => box[0] < o[2] && box[2] > o[0] && box[1] < o[3] && box[3] > o[1]))
        continue;
      taken.push(box);
      shown.add(id);
      let element = this.#labels.get(id);
      if (!element) {
        element = document.createElement('span');
        element.dataset.kind = kind;
        this.element.append(element);
        this.#labels.set(id, element);
      }
      if (element.textContent !== words) element.textContent = words;
      element.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px) translate(-50%, -50%)`;
      element.style.opacity = this.#light.toFixed(2);
    }
    for (const [id, element] of this.#labels) if (!shown.has(id)) element.style.opacity = '0';
  }

  /** Reads the instruments. */
  measure(now: Instant): void {
    const t = Math.max(0, Math.min(this.#space.length, this.seconds(now)));
    const part = this.director.part(t);
    const spot = this.#space.craft(part.follow, t);
    const distances = this.#space.distances(part.follow, t);
    if (!spot || !distances || !this.#aboard) {
      this.flight.set(null);
      return;
    }
    const { v } = this.#overGround(spot, t);
    this.flight.set({
      t,
      part: this.director.parts.indexOf(part),
      craft: part.follow,
      ...distances,
      speed: len(v),
      lunar: spot.home === 'moon',
    });
  }
  #overGround(spot: Spot, t: number): { v: Vec } {
    if (spot.home === 'moon') return { v: spot.v };
    // Close to the Earth the ground counts, which turns along. Far out nobody can see it.
    const height = len(spot.p) - this.#space.earthRadius(spot.p, t);
    const x = Math.max(0, Math.min(1, (height - 50) / 100));
    const spin = mul(this.#space.earthAxes(t)[2], this.file.earth.spin * (1 - x * x * (3 - 2 * x)));
    return { v: sub(spot.v, cross(spin, spot.p)) };
  }

  // The hand of the visitor --------------------------------------------------

  #listen(): void {
    const { element } = this;
    const pointers = this.#pointers;
    element.addEventListener('pointerdown', (event) => {
      element.setPointerCapture(event.pointerId);
      pointers.set(event.pointerId, [event.clientX, event.clientY]);
      this.#hand.rest = false;
    });
    element.addEventListener('pointermove', (event) => {
      const before = pointers.get(event.pointerId);
      if (!before) return;
      const now: [number, number] = [event.clientX, event.clientY];
      const other = [...pointers].find(([id]) => id !== event.pointerId)?.[1];
      if (other) {
        const spread = (a: [number, number]) => Math.hypot(a[0] - other[0], a[1] - other[1]);
        this.#zoom(spread(before) / Math.max(1, spread(now)));
      } else {
        this.#hand.yaw -= (now[0] - before[0]) * 0.0052;
        this.#hand.pitch += (now[1] - before[1]) * 0.0042;
        this.#hand.pitch = Math.max(-1.6, Math.min(1.6, this.#hand.pitch));
      }
      pointers.set(event.pointerId, now);
    });
    const end = (event: PointerEvent) => pointers.delete(event.pointerId);
    element.addEventListener('pointerup', end);
    element.addEventListener('pointercancel', end);
    element.addEventListener(
      'wheel',
      (event) => {
        event.preventDefault();
        this.#hand.rest = false;
        const lines = event.deltaMode === 1 ? 16 : 1;
        this.#zoom(Math.exp(Math.max(-60, Math.min(60, event.deltaY * lines)) * 0.0032));
      },
      { passive: false },
    );
  }
  #zoom(factor: number): void {
    this.#hand.zoom = Math.max(0.12, Math.min(40, this.#hand.zoom * factor));
  }
}

interface World {
  bodies: [Body, Body];
  earth: Body;
  moon: Body;
  sun: Vec;
}
interface Beacon {
  p: Vec;
  color: readonly number[];
  /** Metres. */
  size: number;
}

/** How much of the Sun reaches somebody high above a ball: it sets later for them. */
function daylight(p: Vec, sun: Vec, { center, radius }: Body): number {
  const from = sub(p, center);
  const dip = Math.acos(Math.min(1, radius / len(from)));
  const height = Math.asin(Math.max(-1, Math.min(1, dot(unit(from), sun))));
  return Math.max(0, Math.min(1, (height + dip) / 0.02));
}

/** 102:36:57, when Eagle turned over (Mission Report, table 5-I). */
const WINDOWS_UP = 369_417;
const ZERO: Vec = [0, 0, 0];
const DARK = [0.02, 0.02, 0.02] as const;
