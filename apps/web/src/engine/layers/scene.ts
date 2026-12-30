import { type Instant, parseDate } from '@atlas/chronology';
import type { EruptionFile, FireFile, Ground, I18nText, Scene, SceneFile } from '@atlas/format';
import type { CustomRenderMethodInput, Map as MapLibre } from 'maplibre-gl';
import { type Crowd, crowdOf, type Light, lightsAt, momentOf } from '../crowd.ts';
import type { EruptionPainter } from '../eruption/painter.ts';
import type { FirePainter } from '../fire/painter.ts';
import { flat, Program, toMercator } from '../gl.ts';
import type { HouseCount } from '../labels.ts';
import type { Frame, Layer } from '../layer.ts';
import type { OutbreakPainter } from '../outbreak/painter.ts';

type Gl = WebGL2RenderingContext;

/** From here on streets can be told apart. Farther away a scene is not drawn. */
export const CLOSE = 10;
/** From here on houses can. */
export const HOUSES = 12.6;
/** And from here on a mountain that breaks out, with its cloud. */
export const FAR = 7.3;
const GATES = 24;
const PIECE = 40;
const LIGHT = 3;
/** Days that a wall takes to rise, and a gate to open. */
const RISE = 1.5;
const OPENS = 4 / 1440;
/** And for how long the name of a hot cloud stays on the map. */
const LINGERS = 1.5 / 24;

/** What all three programs share: how bright something is, and how far away. */
const SHARED = `
  uniform vec2 u_viewport;
  uniform float u_ratio;
  uniform float u_zoom;
  uniform vec4 u_gates[${GATES}];      // where, how wide and how far open`;

const WALL_VERTEX = `
  layout(location = 0) in vec4 a_ends;
  layout(location = 1) in vec4 a_life;    // a whole day, and from it: begins, leaves, is gone
  layout(location = 2) in float a_chance;
  ${SHARED}
  uniform vec2 u_center;
  uniform vec2 u_now;
  uniform float u_height;                 // in pixels, 0 draws the line on the ground instead
  out float v_up;
  out float v_side;
  out float v_warm;
  out float v_along;
  out float v_stands;
  flat out float v_shade;
  void main() {
    float along = float(gl_VertexID >> 1);
    float other = float(gl_VertexID & 1);
    vec4 a = projectTile(a_ends.xy);
    vec4 b = projectTile(a_ends.zw);
    vec4 p = mix(a, b, along);
    vec2 here = mix(a_ends.xy, a_ends.zw, along);
    float now = u_now.x - a_life.x + u_now.y;
    float stands = smoothstep(0.0, ${RISE.toFixed(1)}, now - a_life.y - a_chance * 0.5);
    float leaving = mix(a_life.z, a_life.w, a_chance);
    stands *= 1.0 - smoothstep(leaving - 2.0, leaving, now);
    float open = 0.0;
    v_warm = 0.0;
    for (int i = 0; i < ${GATES}; i++) {
      vec4 gate = u_gates[i];
      if (gate.w <= 0.0) continue;
      float d = distance(here, gate.xy) / gate.z;
      open = max(open, gate.w * (1.0 - smoothstep(0.75, 1.0, d)));
      v_warm = max(v_warm, gate.w * exp(-d * d * 0.16));
    }
    stands *= 1.0 - open;
    vec2 direction = (b.xy / b.w - a.xy / a.w) * u_viewport;
    direction = length(direction) > 1e-4 ? normalize(direction) : vec2(1.0, 0.0);
    v_shade = 0.72 + 0.28 * abs(direction.x);
    v_up = other;
    v_side = other * 2.0 - 1.0;
    if (u_height > 0.0) {
      // What is farther away is lower, as everything else on the map.
      float size = projectTile(u_center).w / p.w;
      p.y += other * stands * u_height * size * u_ratio / u_viewport.y * 2.0 * p.w;
    } else {
      vec2 aside = vec2(-direction.y, direction.x);
      p.xy += aside * v_side * 1.9 * u_ratio * stands / u_viewport * 2.0 * p.w;
    }
    v_along = along;
    v_stands = stands;
    gl_Position = p;
  }`;
const WALL_FRAGMENT = `
  in float v_up;
  in float v_side;
  in float v_warm;
  in float v_along;
  in float v_stands;
  flat in float v_shade;
  out vec4 o_color;
  uniform float u_height;
  uniform float u_foot;
  uniform float u_fade;
  const float SLABS = 4.0;
  void main() {
    vec3 concrete = mix(vec3(0.80, 0.84, 0.86) * v_shade, vec3(1.0, 0.80, 0.52), v_warm * 0.75);
    float alpha;
    if (u_height > 0.0) {
      // Dark at its foot and lit from above, with the joints between its slabs and a round top.
      float edge = smoothstep(1.0 - 2.6 / u_height, 1.0 - 1.2 / u_height, v_up);
      float slab = fract(v_along * SLABS);
      float joint = smoothstep(0.0, fwidth(v_along) * SLABS * 1.6, min(slab, 1.0 - slab));
      float fine = smoothstep(0.35, 0.12, fwidth(v_along) * SLABS);
      concrete *= mix(0.34, 0.80, v_up * v_up) * mix(1.0, mix(0.55, 1.0, joint), fine);
      concrete = mix(concrete, vec3(1.0, 0.99, 0.95), edge * 0.92);
      alpha = max(mix(0.80, 0.66, v_up), edge * 0.95);
    } else {
      float soft = 1.0 - smoothstep(0.55, 1.0, abs(v_side));
      alpha = soft * u_foot;
    }
    alpha *= u_fade * smoothstep(0.0, 0.05, v_stands);
    o_color = vec4(concrete * alpha, alpha);
  }`;

const GATE_VERTEX = `
  ${SHARED}
  uniform float u_checked[${GATES}];
  out vec2 v_p;
  flat out float v_open;
  flat out float v_checked;
  flat out float v_seed;
  void main() {
    vec4 gate = u_gates[gl_InstanceID];
    vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
    v_p = corner;
    v_open = gate.w;
    v_checked = u_checked[gl_InstanceID];
    v_seed = float(gl_InstanceID) * 0.37;
    vec4 p = projectTile(gate.xy);
    float size = 64.0 * exp2(clamp(u_zoom - 13.0, -1.6, 1.4) * 0.7) * u_ratio;
    p.xy += corner * size / u_viewport * 2.0 * p.w;
    gl_Position = max(v_open, v_checked) > 0.0 ? p : vec4(2.0, 2.0, 2.0, 1.0);
  }`;
const GATE_FRAGMENT = `
  in vec2 v_p;
  flat in float v_open;
  flat in float v_checked;
  flat in float v_seed;
  out vec4 o_color;
  uniform float u_wall;
  uniform float u_fade;
  void main() {
    float r = length(v_p);
    if (r > 1.0) discard;
    float w = fwidth(r);
    vec3 warm = vec3(1.0, 0.76, 0.42);
    float glow = exp(-r * r * 5.0) * 0.55 * v_open;
    float beat = fract(u_wall * 0.28 + v_seed);
    float ring = (1.0 - smoothstep(0.0, w * 2.0, abs(r - 0.16 - beat * 0.7))) * pow(1.0 - beat, 1.6) * 0.5 * v_open;
    float rim = 1.0 - smoothstep(0.0, w * 1.6, abs(r - 0.13));
    vec3 c = warm * (glow + ring) + mix(vec3(1.0, 0.66, 0.30), vec3(1.0, 0.95, 0.82), v_open) * rim * 0.9;
    float a = glow * 0.55 + ring * 0.6 + rim * 0.9;
    float edge = 1.0 - smoothstep(0.8, 1.0, r);
    o_color = vec4(c, a) * edge * u_fade * max(v_open, v_checked);
  }`;

const LIGHT_VERTEX = `
  layout(location = 0) in vec2 a_at;
  layout(location = 1) in float a_glow;
  ${SHARED}
  out vec2 v_p;
  flat out float v_glow;
  void main() {
    vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
    v_p = corner;
    v_glow = a_glow;
    vec4 p = projectTile(a_at);
    float size = 4.0 * exp2(clamp(u_zoom - 13.0, -1.5, 1.5) * 0.5) * u_ratio;
    p.xy += corner * size / u_viewport * 2.0 * p.w;
    gl_Position = p;
  }`;
const LIGHT_FRAGMENT = `
  in vec2 v_p;
  flat in float v_glow;
  out vec4 o_color;
  uniform float u_fade;
  void main() {
    float r = dot(v_p, v_p);
    if (r > 1.0) discard;
    float core = exp(-r * 9.0);
    float halo = exp(-r * 2.6) * (1.0 - r) * 0.34;
    vec3 c = vec3(1.0, 0.90, 0.72) * core + vec3(1.0, 0.68, 0.34) * halo;
    o_color = vec4(c, core * 0.9 + halo * 0.35) * v_glow * u_fade;
  }`;

export interface GateLabel {
  name: I18nText;
  at: [number, number];
  state: 'closed' | 'checked' | 'open';
  /** When it came into this state, or will open. */
  since: Instant;
  /** The source knows the day but no clock, or says "about". */
  vague: 'day' | 'about' | null;
  note: I18nText | null;
}

export interface Landmark {
  name: I18nText;
  at: [number, number];
  tone: 'place' | 'far' | 'well' | 'clue' | 'ring';
  /** Its name stands above it, because the next place lies just below. */
  above?: boolean;
  note?: I18nText;
}

interface Gate {
  mercator: [number, number];
  checked: Instant;
  opened: Instant;
  source: Scene['gates'][number];
}

interface Stage {
  file: SceneFile;
  crowd: Crowd;
  gates: Gate[];
  center: [number, number];
  /** Vertices of all pieces of wall. */
  pieces: Float32Array;
  /** Draws the houses and those who fell ill in them. Comes with the first scene that has some. */
  outbreak: OutbreakPainter | null;
  /** The same for a city that burns. */
  fire: FirePainter | null;
  /** And for a town that is buried. */
  eruption: EruptionPainter | null;
}

/** What a visitor or a story can switch on in a scene. */
export interface SceneView {
  /** Which well is the nearest on foot. */
  ways: boolean;
  /** The cut through the ground. */
  section: boolean;
  /** On which day it burned where. */
  days: boolean;
  /** A fire without its smoke. */
  clear: boolean;
  /** Where people were found. */
  finds: boolean;
}
export const NO_VIEW: SceneView = {
  ways: false,
  section: false,
  days: false,
  clear: false,
  finds: false,
};

/** A gap in the wall, in metres to each side. Wider than it was, or nobody would see it. */
const GAP = 75;

/** A place seen from close by: a wall that stands and falls, gates, and people on their way. */
export class SceneLayer implements Layer {
  readonly id = 'scene';
  readonly below = 'label-sea';
  visible = true;
  /** The scene that can be seen right now, if there is one. */
  active: SceneFile | null = null;
  lights: Light[] = [];
  view: SceneView = NO_VIEW;
  /** Too far away for houses. */
  #far = false;

  #gl: Gl | null = null;
  #stages: Stage[] = [];
  #stage: Stage | null = null;
  #map: MapLibre | null = null;
  #wall: Program | null = null;
  #gate: Program | null = null;
  #light: Program | null = null;
  #wallVao: WebGLVertexArrayObject | null = null;
  #lightVao: WebGLVertexArrayObject | null = null;
  #emptyVao: WebGLVertexArrayObject | null = null;
  #wallBuffer: WebGLBuffer | null = null;
  #lightBuffer: WebGLBuffer | null = null;
  #uploaded: Stage | null = null;

  async add(file: SceneFile): Promise<void> {
    const stage = stageOf(file);
    this.#stages.push(stage);
    if (!this.#gl) return;
    if (file.outbreak) {
      const { OutbreakPainter } = await import('../outbreak/painter.ts');
      stage.outbreak = OutbreakPainter.of(this.#gl, file);
    }
    if (file.fire) {
      const { FirePainter } = await import('../fire/painter.ts');
      stage.fire = new FirePainter(this.#gl, file, file.fire);
    }
    if (file.eruption) {
      const { EruptionPainter } = await import('../eruption/painter.ts');
      stage.eruption = new EruptionPainter(this.#gl, file, file.eruption);
    }
  }

  /** How much of each part of the ground there is, from 0 to 1. */
  ground(now: Instant): Partial<Record<Ground['what'], number>> {
    const shown: Partial<Record<Ground['what'], number>> = {};
    for (const { properties } of this.#stage?.file.ground.features ?? []) {
      const { what, from, leaves, to } = properties;
      if (now < (from ?? now) || now >= (to ?? Number.POSITIVE_INFINITY)) continue;
      const rest = leaves !== null && to !== null ? (to - now) / (to - leaves) : 1;
      shown[what] = Math.round(Math.min(1, rest) * 20) / 20;
    }
    return shown;
  }

  /** The gates and what is known about them at this moment. */
  gates(now: Instant): GateLabel[] {
    return (this.#stage?.gates ?? [])
      .filter(({ checked, opened }) => now > checked - 1 && now < opened + 45)
      .map(({ opened, checked, source }) => {
        const state = now >= opened ? 'open' : now >= checked ? 'checked' : 'closed';
        const claim = state === 'checked' ? (source.checked ?? source.opened) : source.opened;
        const day = parseDate(claim.t).precision !== 'minute';
        return {
          name: source.name,
          at: source.at,
          state,
          since: state === 'checked' ? checked : opened,
          vague: day ? 'day' : claim.confidence === 'approximate' ? 'about' : null,
          note: claim.note ?? null,
        };
      });
  }

  /** Names of places in the scene, and what there is to know about them right now. */
  landmarks(now: Instant): Landmark[] {
    const stage = this.#stage;
    if (!stage) return [];
    const { landmarks, outbreak, eruption } = stage.file.scene;
    if (eruption && this.#far)
      return [eruption.mountain, ...eruption.reached].map(
        ({ name, at }, _, all): Landmark => ({
          name,
          at,
          tone: 'far',
          above: all.some(({ at: [x, y] }) => y < at[1] && Math.hypot(x - at[0], y - at[1]) < 0.09),
        }),
      );
    const wells = (outbreak?.wells ?? []).filter((well) => well.suspect || this.view.ways);
    return [
      ...landmarks.map(({ name, at }): Landmark => ({ name, at, tone: 'place' })),
      ...wells.map(({ name, at, closed }): Landmark => {
        const note = closed && now >= momentOf(closed.t) ? closed.note : undefined;
        return { name, at, tone: 'well', ...(note ? { note } : {}) };
      }),
      ...cluesOf(stage.file)
        // A cloud has a name on the map only while it is there.
        .filter(({ far, t }) => !far && !(eruption && t && (now < t || now > t + LINGERS)))
        .map(
          ({ name, at, t }): Landmark => ({ name, at, tone: t === undefined ? 'clue' : 'ring' }),
        ),
    ];
  }

  /** The building of a burning city at a place of the picture, as in `houseAt`. */
  buildingAt(x: number, y: number, near: number): FireFile['buildings'][number] | null {
    return (this.active?.fire && this.#stage?.fire?.buildingAt(x, y, near)) || null;
  }

  /** What stood in a buried town at a place of the picture. */
  monumentAt(x: number, y: number, near: number): I18nText | null {
    return (this.active?.eruption && this.#stage?.eruption?.at(x, y, near)) || null;
  }

  /** Who was found in a buried town at a place of the picture. */
  findAt(x: number, y: number, near: number, now: number): EruptionFile['finds'][number] | null {
    return (this.active?.eruption && this.#stage?.eruption?.findAt(x, y, near, now)) || null;
  }

  /** The house of an outbreak at a place of the picture, in parts of its width and height. */
  houseAt(x: number, y: number, near: number): (HouseCount & { street: string }) | null {
    const stage = this.#stage;
    const house = this.active?.outbreak && stage?.outbreak?.houseAt(x, y, near);
    if (!house) return null;
    return {
      street: house.street,
      dead: house.seized.length,
      of: stage?.file.outbreak?.streets[house.street],
    };
  }

  attach(map: MapLibre, gl: Gl): void {
    this.#map = map;
    this.#gl = gl;
    this.#wall = new Program(gl, WALL_VERTEX, WALL_FRAGMENT);
    this.#gate = new Program(gl, GATE_VERTEX, GATE_FRAGMENT);
    this.#light = new Program(gl, LIGHT_VERTEX, LIGHT_FRAGMENT);
    const layout = (sizes: number[]) => {
      const vao = gl.createVertexArray();
      const buffer = gl.createBuffer();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      const stride = sizes.reduce((a, b) => a + b, 0) * 4;
      let offset = 0;
      sizes.forEach((size, location) => {
        gl.enableVertexAttribArray(location);
        gl.vertexAttribPointer(location, size, gl.FLOAT, false, stride, offset);
        gl.vertexAttribDivisor(location, 1);
        offset += size * 4;
      });
      gl.bindVertexArray(null);
      return { vao, buffer };
    };
    ({ vao: this.#wallVao, buffer: this.#wallBuffer } = layout([4, 4, 1]));
    ({ vao: this.#lightVao, buffer: this.#lightBuffer } = layout([2, 1]));
    this.#emptyVao = gl.createVertexArray();
  }

  update(frame: Frame): boolean {
    const { now, wall, zoom, still } = frame;
    const center = this.#map?.getCenter();
    this.#stage =
      (center &&
        this.#stages.find(
          ({ file, center: [lon, lat] }) =>
            now >= file.start &&
            now < file.end &&
            zoom > (file.eruption ? FAR : CLOSE - 1.5) &&
            Math.abs(center.lng - lon) < 1.2 &&
            Math.abs(center.lat - lat) < 0.8,
        )) ||
      null;
    this.active = this.#stage?.file ?? null;
    this.lights =
      this.visible && this.#stage && zoom > CLOSE
        ? lightsAt(this.#stage.crowd, now, still ? 0 : wall)
        : [];
    const { outbreak, fire, eruption } = this.#stage ?? {};
    const painter = outbreak ?? fire ?? eruption;
    this.#far = zoom <= HOUSES;
    const alive = zoom > (eruption ? FAR : HOUSES) && painter?.update(frame, this.view);
    return alive || this.lights.length > 0;
  }

  render(gl: Gl, args: CustomRenderMethodInput, frame: Frame): void {
    const stage = this.#stage;
    const [wall, gate, light] = [this.#wall, this.#gate, this.#light];
    if (!this.visible || !stage || !wall || !gate || !light || !this.#map) return;
    const { now, zoom, ratio, speed } = frame;
    if (stage.file.outbreak || stage.file.fire || stage.file.eruption) {
      const there = smooth(HOUSES, HOUSES + 1, zoom);
      stage.eruption?.far(args, frame);
      if (there <= 0) return;
      stage.outbreak?.render(args, frame, there, this.#map.getPitch());
      stage.fire?.render(args, frame, there, this.#map.getBearing());
      const { lng, lat } = this.#map.getCenter();
      stage.eruption?.render(args, frame, there, this.#map.getBearing(), [lng, lat]);
      return;
    }
    const fade = smooth(CLOSE - 1.2, CLOSE + 0.4, zoom);
    const near = smooth(CLOSE + 0.2, CLOSE + 1.4, zoom);
    const open = new Float32Array(GATES * 4);
    const checked = new Float32Array(GATES);
    stage.gates.slice(0, GATES).forEach(({ mercator, opened, checked: from }, i) => {
      const wide = GAP * stage.crowd.metre;
      open.set([...mercator, wide, Math.max(0, Math.min(1, (now - opened) / OPENS))], i * 4);
      // Weeks later a gate is a gap in the wall like any other.
      const news = Math.max(0, 1 - Math.max(0, now - opened - 3) / 6);
      checked[i] = now >= from ? news : 0;
    });
    const common = (program: Program, brightness: number) => {
      program
        .use(args)
        .float('u_viewport', gl.drawingBufferWidth, gl.drawingBufferHeight)
        .float('u_ratio', ratio)
        .float('u_zoom', zoom)
        .float('u_fade', brightness);
      gl.uniform4fv(program.at('u_gates'), open);
      return program;
    };
    flat(gl);

    if (this.#uploaded !== stage) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.#wallBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, stage.pieces, gl.STATIC_DRAW);
      this.#uploaded = stage;
    }
    const day = Math.floor(now);
    const center = this.#map.getCenter();
    const height = 21 * 2 ** (Math.max(-2, Math.min(1.5, zoom - 13)) * 0.8);
    const tilt = Math.sin((this.#map.getPitch() * Math.PI) / 180);
    gl.bindVertexArray(this.#wallVao);
    for (const size of [0, height * tilt]) {
      if (size === 0 || size > 1.5) {
        common(wall, fade)
          .float('u_center', ...toMercator(center.lng, center.lat))
          .float('u_now', day, now - day)
          .float('u_height', size)
          // From above the line is all there is to see. From the side it is only the shadow.
          .float('u_foot', 0.95 - 0.6 * smooth(2, 10, height * tilt));
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, stage.pieces.length / 9);
      }
    }

    // Light adds to light.
    gl.bindVertexArray(this.#emptyVao);
    common(gate, near).float('u_wall', frame.still ? 0.3 : frame.wall);
    gl.uniform1fv(gate.at('u_checked'), checked);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, Math.min(GATES, stage.gates.length));

    if (this.lights.length > 0) {
      // At a pace of hours per second nobody could follow a single light, so they blur.
      const metresPerPixel = 1 / (stage.crowd.metre * 512 * 2 ** zoom);
      const jump = (speed * frame.dt * 1440 * 77) / metresPerPixel;
      const data = new Float32Array(this.lights.length * LIGHT);
      this.lights.forEach(({ x, y, glow }, i) => {
        data.set([x, y, glow], i * LIGHT);
      });
      gl.bindVertexArray(this.#lightVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.#lightBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
      common(light, near * Math.min(1, Math.max(0.25, 16 / Math.max(16, jump))));
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.lights.length);
    }
    gl.bindVertexArray(null);
  }
}

export const smooth = (from: number, to: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

function stageOf(file: SceneFile): Stage {
  const crowd = crowdOf(file.scene);
  const gates = file.scene.gates.map((source): Gate => {
    const opened = momentOf(source.opened.t);
    return {
      source,
      opened,
      checked: source.checked ? momentOf(source.checked.t) : opened,
      mercator: toMercator(source.at[0], source.at[1]),
    };
  });
  const pieces: number[] = [];
  for (const { geometry, properties } of file.ground.features) {
    if (properties.what !== 'wall' || geometry.type !== 'MultiLineString') continue;
    const from = properties.from ?? file.start;
    const { leaves, to } = properties;
    const life = [from, 0, (leaves ?? to ?? file.end) - from, (to ?? file.end) - from];
    for (const line of geometry.coordinates) {
      const points = line.map(([lon = 0, lat = 0]) => toMercator(lon, lat));
      for (const [a, b] of cut(points, PIECE * crowd.metre))
        pieces.push(...a, ...b, ...life, (pieces.length * 0.0686) % 1);
    }
  }
  const at = [
    ...gates.map((g) => g.source),
    ...(file.scene.outbreak?.wells ?? []),
    ...(file.fire?.places ?? []),
    ...(file.eruption ? [{ at: file.eruption.origin }] : []),
  ].map((p) => p.at);
  const middle = (axis: 0 | 1) => at.reduce((sum, p) => sum + p[axis], 0) / Math.max(1, at.length);
  return {
    file,
    crowd,
    gates,
    center: [middle(0), middle(1)],
    pieces: Float32Array.from(pieces),
    outbreak: null,
    fire: null,
    eruption: null,
  };
}

/** Places of a scene that have something to tell, and the moment they tell about. */
export interface Clue {
  id: string;
  name: I18nText;
  at: [number, number];
  short: I18nText;
  text: I18nText;
  t?: Instant;
  /** It lies so far away that both it and the mountain should be in the picture. */
  far?: boolean;
}
export function cluesOf(file: SceneFile | null): Clue[] {
  return [
    ...(file?.scene.outbreak?.clues ?? []),
    ...(file?.fire?.places ?? []).flatMap(({ short, text, ...place }) =>
      short && text ? [{ ...place, short, text }] : [],
    ),
    ...(file?.eruption ? hoursOf(file, file.eruption) : []),
    ...(file?.eruption?.places ?? []),
  ];
}

/** What happened in the town and around the bay, one after the other. */
function hoursOf({ start }: SceneFile, { currents, reached }: EruptionFile): Clue[] {
  const told = ({ minute, short, text, ...rest }: EruptionFile['reached'][number], far: boolean) =>
    short && text ? [{ ...rest, short, text, t: start + minute / 1440, far }] : [];
  return [
    ...currents.flatMap(({ id, name, at, short, text, minute }) =>
      told({ id, name, at, short, text, minute }, false),
    ),
    ...reached.flatMap((place) => told(place, true)),
  ].sort((a, b) => a.t - b.t);
}

/** Short pieces, so that a gap can open in the middle of a long straight wall. */
function cut(line: [number, number][], most: number): [[number, number], [number, number]][] {
  return line.slice(1).flatMap((b, i) => {
    const a = line[i] as [number, number];
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / most));
    const at = (k: number): [number, number] => [
      a[0] + ((b[0] - a[0]) * k) / n,
      a[1] + ((b[1] - a[1]) * k) / n,
    ];
    return Array.from({ length: n }, (_, k): [[number, number], [number, number]] => [
      at(k),
      at(k + 1),
    ]);
  });
}
