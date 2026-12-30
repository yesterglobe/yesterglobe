import { fromGregorian, type Instant, type Locale, parseSpan } from '@atlas/chronology';
import type {
  AssetInfo,
  FrontMeta,
  LonLat,
  Manifest,
  RecordDetail,
  RecordSummary,
  SceneFile,
  WeatherMeta,
} from '@atlas/format';
import { type GeoJSONSource, Map as MapLibre, setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { Clock } from './clock.ts';
import { api, RecordIndex } from './data/api.ts';
import { TerritoryModel } from './data/territories.ts';
import { Observable } from './emitter.ts';
import { Eras } from './eras.ts';
import { fromMercator, toMercator } from './gl.ts';
import { gateClock, holderOf, houseDetail, stateLabels, weight } from './labels.ts';
import type { Frame, Layer } from './layer.ts';
import { AtmosphereLayer } from './layers/atmosphere.ts';
import { FrontLayer } from './layers/fronts.ts';
import { MarkLayer } from './layers/marks.ts';
import { MovementLayer } from './layers/movements.ts';
import {
  CLOSE,
  cluesOf,
  FAR,
  type GateLabel,
  HOUSES,
  NO_VIEW,
  SceneLayer,
  type SceneView,
  smooth,
} from './layers/scene.ts';
import { TerritoryLayer } from './layers/territories.ts';
import { WeatherLayer } from './layers/weather.ts';
import type { Passage, Ship, Zone } from './passage.ts';
import { Quality } from './quality.ts';
import type { Watch } from './sea/sinking.ts';
import { createStyle, NAMES, paintEra, paintGround } from './style.ts';
import { darkness } from './sun.ts';
import { missionTime, secondsOf } from './voyage/time.ts';
import type { Flight } from './voyage/voyage.ts';
import {
  ABOARD,
  around,
  between,
  fit,
  nextSpan,
  SHORTEST,
  spanOf,
  type TimeWindow,
  zoomed,
} from './window.ts';

setWorkerUrl(workerUrl);

export type LayerName = 'territories' | 'fronts' | 'marks' | 'movements' | 'weather';
export interface View {
  center: [number, number];
  zoom: number;
  pitch?: number;
  bearing?: number;
}
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
export interface Happening {
  record: RecordSummary;
  opacity: number;
}

/** How close one can get: anywhere, and where a scene has something to show. */
export const NEAREST = { anywhere: 10.5, scene: 15, houses: 18.4 };
/** Seconds that the window of the timeline takes to a new place. */
const TRAVEL = 0.4;
/** From here on the stripes on the map are the land of those whom strangers came to rule. */
const COLUMBUS = fromGregorian(1492, 10, 12);

interface Town {
  name: string;
  at: [number, number];
  /** When it is shown: during every campaign it belongs to, not in the years between. */
  spans: [start: Instant, end: Instant][];
  /** Who held it, in order; the first one from the start. */
  holders: { t: Instant; color: string }[];
}

/**
 * Brings time, data and layers together. The interface talks to this class only; it
 * never touches the map or a shader.
 */
export class Atlas {
  readonly manifest: Manifest;
  readonly clock: Clock;
  readonly map: MapLibre;

  readonly ready = new Observable(false);
  /** The current time for display, at most twenty times per second. */
  readonly time: Observable<Instant>;
  readonly window: Observable<TimeWindow>;
  readonly happenings = new Observable<Happening[]>([]);
  /** Whose stripes can be seen, which need a word of explanation. */
  readonly peopled = new Observable<'early' | 'indigenous' | null>(null);
  /** Whether a scene can be seen, which needs one as well. */
  readonly staged = new Observable(false);
  /** Whether that scene shows people as lights. */
  readonly lit = new Observable(false);
  /** The gates of that scene, and how it stands with them. */
  readonly gates = new Observable<GateLabel[]>([]);
  /** The scene with the houses of an outbreak or a fire, while they can be seen. */
  readonly quarter = new Observable<SceneFile | null>(null);
  /** The trace in it that somebody looks at. */
  readonly clue = new Observable<string | null>(null);
  /** What is switched on in a scene. */
  readonly sceneView = new Observable<SceneView>(NO_VIEW);
  #news = '';
  /** The scene beside the map that one is in, and what its instruments show. */
  readonly aboard = new Observable<Ship | null>(null);
  readonly flight = new Observable<Flight | null>(null);
  readonly watch = new Observable<Watch | null>(null);
  /** The time that clocks showed there, if it was one of their own. */
  readonly zone = new Observable<Zone | null>(null);
  #passages = new Map<string, Promise<Passage | null>>();
  #passage: Passage | null = null;
  #boarding: string | null = null;
  #part: { pace: number } | null = null;
  readonly selection = new Observable<string | null>(null);
  readonly hover = new Observable<{ x: number; y: number; title: string; detail: string } | null>(
    null,
  );
  readonly flat = new Observable(false);
  /** Lets the pace follow the visible part of the timeline. */
  readonly autoRate = new Observable(true);
  readonly locale: Observable<Locale>;
  readonly layers = new Observable<Record<LayerName, boolean>>({
    territories: true,
    fronts: true,
    marks: true,
    movements: true,
    weather: false,
  });

  readonly territories: TerritoryLayer;
  readonly fronts: FrontLayer;
  readonly marks: MarkLayer;
  readonly movements = new MovementLayer();
  readonly weather = new WeatherLayer();
  readonly scene = new SceneLayer();
  readonly atmosphere = new AtmosphereLayer();
  readonly index: RecordIndex;

  #order: Layer[];
  #eras: Eras;
  #era = '';
  #frame: Frame;
  #last = performance.now();
  #labelsDue = 0;
  #cover: Box | null = null;
  #covered = new Map<string, { source: string; id: string }>();
  #quality = new Quality(window.devicePixelRatio);
  #stale = { states: true, marks: true };
  #loaded = new Set<string>();
  #fronts: { pack: Awaited<ReturnType<typeof api.pack<FrontMeta>>>; meta: FrontMeta }[] = [];
  #towns = new Map<string, Town>();
  #taken = -1;
  #tracks: RecordDetail[] = [];
  #frameListeners = new Set<(frame: Frame) => void>();
  #running = true;
  #showcase = false;
  #padding = { top: 0, right: 0, bottom: 0, left: 0 };
  /** Where the text of a story begins, from the top. */
  #telling: number | null = null;
  #flight: { view: View; until: number } | null = null;
  #travel: { from: TimeWindow; to: TimeWindow; elapsed: number } | null = null;
  /** Where the window began one frame ago. */
  #seen = 0;

  static async create(container: HTMLElement, manifest: Manifest, locale: Locale): Promise<Atlas> {
    const asset = manifest.assets.find((a) => a.type === 'territories');
    if (!asset) throw new Error('The build has no territories');
    const [model] = await Promise.all([
      TerritoryModel.load(new URL(asset.url, location.href).href),
      // Labels are drawn into textures once; a font that arrives later would never show.
      document.fonts.load('600 24px "Archivo Variable"'),
      document.fonts.load('italic 24px "Newsreader Variable"'),
    ]);
    return new Atlas(container, manifest, model, locale);
  }

  private constructor(
    container: HTMLElement,
    manifest: Manifest,
    model: TerritoryModel,
    locale: Locale,
  ) {
    this.manifest = manifest;
    this.locale = new Observable<Locale>(locale);
    this.clock = new Clock(manifest.extent.start, manifest.extent);
    this.time = new Observable(this.clock.now);
    this.window = new Observable<TimeWindow>({ ...manifest.extent });
    this.index = new RecordIndex(() => {
      this.#stale.marks = true;
      this.#loadTracks();
    });
    this.#eras = new Eras(manifest.presentation);
    this.territories = new TerritoryLayer(model);
    this.fronts = new FrontLayer(model, this.territories);
    this.marks = new MarkLayer(manifest.presentation, () => this.index.records.values());
    this.#order = [
      this.territories,
      this.fronts,
      this.scene,
      this.movements,
      this.weather,
      this.atmosphere,
      this.marks,
    ];
    this.territories.onChange = () => {
      this.#stale.states = true;
    };
    this.marks.onChange = () => {
      this.#stale.marks = true;
    };
    this.#frame = {
      now: this.clock.now,
      speed: 0,
      dt: 0,
      wall: 0,
      zoom: 1.6,
      ratio: 1,
      span: manifest.extent.end - manifest.extent.start,
      still: matchMedia('(prefers-reduced-motion: reduce)').matches,
    };

    this.map = new MapLibre({
      container,
      style: createStyle(manifest.assets, this.#eras.at(this.clock.now).colors, location.origin),
      center: [28, 30],
      zoom: 1.7,
      minZoom: 0.6,
      maxZoom: NEAREST.anywhere,
      maxPitch: 70,
      pixelRatio: this.#quality.ratio,
      attributionControl: false,
      renderWorldCopies: false,
      fadeDuration: 250,
      canvasContextAttributes: { antialias: true, contextType: 'webgl2' },
    });
    this.map.on('style.load', () => {
      // Reserves the room of a mark, see the layer "mark-room".
      const side = 18;
      this.map.addImage('room', {
        width: side,
        height: side,
        data: new Uint8Array(side * side * 4),
      });
    });
    this.map.on('load', () => {
      for (const layer of this.#order) this.#mount(layer);
      this.#applyEra(true);
      this.ready.set(true);
      // Language, layers and projection may have been chosen while the map was still loading.
      this.#translate();
      this.#showLayers();
      if (this.flat.get()) this.map.setProjection({ type: 'mercator' });
    });
    this.map.on('moveend', () => {
      this.#stale.marks = true;
    });
    this.map.on('mousemove', (event) => this.#point(event.point.x, event.point.y));
    this.map.on('mouseout', () => this.hover.set(null));
    this.map.on('click', (event) => {
      const { x, y } = event.point;
      const clue = this.#clueAt(x, y);
      if (clue) this.follow(clue);
      else this.select(this.#markAt(x, y)?.record.id ?? null);
    });
    this.layers.subscribe(() => this.#showLayers());
    this.sceneView.subscribe(() => {
      this.scene.view = this.sceneView.get();
      this.map.triggerRepaint();
    });
    this.locale.subscribe(() => this.#translate());
    requestAnimationFrame(this.#tick);
  }

  onFrame(listener: (frame: Frame) => void): () => void {
    this.#frameListeners.add(listener);
    return () => this.#frameListeners.delete(listener);
  }

  /** Out of sight nothing has to be drawn. */
  rest(on: boolean): void {
    if (on === !this.#running) return;
    this.#running = !on;
    if (on) return;
    this.#last = performance.now();
    requestAnimationFrame(this.#tick);
  }

  dispose(): void {
    this.#running = false;
    for (const passage of this.#passages.values()) void passage.then((p) => p?.dispose());
    this.map.remove();
  }

  // Commands ---------------------------------------------------------------

  select(id: string | null): void {
    this.selection.set(id);
    this.marks.highlight = id;
  }

  /** Goes to where a scene is played, and to the moment before it begins. */
  async stage({ summary, record }: RecordDetail): Promise<void> {
    const { start, end, at } = summary;
    if (this.flies(record.id)) {
      this.clock.pause();
      this.select(null);
      this.clock.seek(start);
      // The map shows where it begins, before it stays behind.
      const seconds = this.#frame.still || !at ? 0 : 2.4;
      if (at) this.fly({ center: at, zoom: 9 }, seconds);
      const loading = this.#load(record.id);
      await new Promise((done) => setTimeout(done, seconds * 900));
      const passage = await loading;
      return this.board(record.id, passage?.ship.file.start ?? start);
    }
    this.glideWindow(around((start + end) / 2, Math.max(SHORTEST, (end - start) * 1.15)));
    this.clock.seek(start);
    this.select(record.id);
    const closer = this.closer(record.id);
    const zoom = Math.max(this.fitZoom(12.2 + closer), CLOSE + 1);
    if (at) this.fly({ center: at, zoom, pitch: 55, bearing: -20 }, 4);
  }

  /** Levels of zoom that a scene needs beyond those a view can name. */
  closer(id: string | undefined): number {
    if (id === undefined) return 0;
    const name = `scene-${id.replace(':', '-')}`;
    return this.manifest.assets.find((asset) => asset.id === name)?.closer ?? 0;
  }

  /** Looks at one of the places that told something about the cause. */
  follow(id: string | null): void {
    this.clue.set(id);
    const clue = cluesOf(this.quarter.get()).find((c) => c.id === id);
    if (!clue) return;
    if (clue.t !== undefined) {
      this.clock.pause();
      // A little later there is something to see. A hot cloud is over the town in minutes.
      this.clock.seek(clue.t + (this.quarter.get()?.eruption ? 4 / 1440 : 1 / 24));
    }
    const mountain = this.quarter.get()?.eruption?.mountain.at;
    if (clue.far && mountain) this.#across(clue.at, mountain);
    else this.approach(clue.at, clue.t === undefined ? 17 : 15.6);
  }

  /** Looks at a mountain and at a place below it from the other side of the water. */
  #across([lon, lat]: LonLat, [x, y]: LonLat): void {
    const wide = Math.hypot((x - lon) * Math.cos((y * Math.PI) / 180), y - lat);
    this.fly(
      {
        center: [(x + lon) / 2, (y + lat) / 2],
        zoom: Math.max(FAR + 0.7, this.fitZoom(Math.min(10.4, 7.9 - Math.log2(wide)))),
        pitch: 62,
        bearing: 20,
      },
      2.4,
    );
  }

  /** The clue whose name is written here. */
  #clueAt(x: number, y: number): string | null {
    const clues = cluesOf(this.quarter.get());
    if (clues.length === 0 || !this.map.getLayer('landmark')) return null;
    const [name] = this.map.queryRenderedFeatures([x, y], { layers: ['landmark'] });
    const named = clues.find((clue) => clue.name.en === name?.properties.id);
    const ringed = clues.find(({ at, t }) => {
      const ring = this.map.project(at);
      return t !== undefined && Math.hypot(ring.x - x, ring.y - y) < 14;
    });
    return (named ?? ringed)?.id ?? null;
  }

  /** Switches something on or off in a scene. */
  show(view: Partial<SceneView>): void {
    this.sceneView.update((now) => ({ ...now, ...view }));
  }

  /** Whether a record is told in a scene of its own, beside the map. */
  flies(id: string | undefined): id is string {
    return id !== undefined && this.#hangar(id) !== undefined;
  }
  #hangar(id: string): AssetInfo | undefined {
    const name = id.replace(':', '-');
    return this.manifest.assets.find(
      ({ type, id: asset }) =>
        (type === 'voyage' || type === 'sinking') && asset === `${type}-${name}`,
    );
  }
  /** The part of the program that draws a scene comes with the first one of its kind. */
  #load(id: string): Promise<Passage | null> {
    const known = this.#passages.get(id);
    if (known) return known;
    const asset = this.#hangar(id);
    const parent = this.map.getContainer();
    const passage = (async (): Promise<Passage | null> => {
      if (!asset) return null;
      if (asset.type === 'sinking') {
        const [{ SinkingScene }, file] = await Promise.all([
          import('./sea/sinking.ts'),
          api.sinking(asset),
        ]);
        return new SinkingScene(parent, file, this.watch);
      }
      const [{ Voyage }, file] = await Promise.all([
        import('./voyage/voyage.ts'),
        api.voyage(asset),
      ]);
      return new Voyage(parent, file, this.flight);
    })().catch((error: unknown) => {
      // Without it the map still tells the story.
      console.warn(error);
      this.#passages.delete(id);
      return null;
    });
    this.#passages.set(id, passage);
    return passage;
  }

  /**
   * Leaves the map and goes along from a moment on. `pace` is how many seconds of the scene will
   * pass in one second, for whoever knows it already.
   */
  async board(id: string, at: Instant, pace?: number): Promise<void> {
    this.#boarding = id;
    const passage = await this.#load(id);
    // Somebody may have turned the page in the meantime.
    if (this.#boarding !== id) return;
    if (!passage) {
      this.disembark();
      return;
    }
    if (this.#passage !== passage) this.#passage?.leave();
    this.#passage = passage;
    this.#part = null;
    this.hover.set(null);
    this.select(null);
    passage.board(pace);
    this.aboard.set(passage.ship);
    this.zone.set(passage.zone);
    if (pace === undefined) {
      this.clock.seek(at);
      this.#keepPace(true);
    }
  }
  /** Comes on board in the middle of it. */
  async join(id: string, seconds: number): Promise<void> {
    this.#boarding = id;
    const passage = await this.#load(id);
    if (this.#boarding === id) await this.board(id, passage?.instant(seconds) ?? this.clock.now);
  }
  /** While somebody is on the way on board, the address still holds what they asked for. */
  get arriving(): boolean {
    return this.#boarding !== null && !this.#passage?.aboard;
  }
  /** How long the voyage or the sinking has lasted, in seconds. */
  get since(): number | null {
    return this.#passage?.aboard ? this.#passage.seconds(this.clock.now) : null;
  }
  /** Goes to a second of the scene. */
  flyTo(seconds: number): void {
    if (!this.#passage?.aboard) return;
    this.clock.seek(this.#passage.instant(seconds));
    this.#part = null;
    this.#keepPace(true);
  }
  /** Back to the map, at the same moment. */
  disembark(): void {
    this.#boarding = null;
    if (!this.#passage?.aboard) return;
    this.#passage.leave();
    this.aboard.set(null);
    this.zone.set(null);
    this.setWindow(this.window.get());
  }

  /** Each part has a pace of its own, and the timeline follows it. */
  #keepPace(now = false): void {
    const passage = this.#passage;
    if (!passage?.aboard) return;
    const { clock } = this;
    const { playing } = clock.state.get();
    const { start, end } = passage.ship.file;
    if (playing && clock.now >= end) {
      clock.pause();
      clock.seek(end - 1e-7);
    }
    // Who goes on to another year has left the ship.
    if (clock.now < start - 0.02 || clock.now > end + 0.02) {
      this.disembark();
      return;
    }
    const part = passage.part(clock.now);
    if (part === this.#part || !(playing || now)) return;
    this.#part = part;
    if (!this.autoRate.get()) return;
    const span = (part.pace * 50) / 86_400;
    this.glideWindow({ start: clock.now - span * 0.3, end: clock.now + span * 0.7 });
  }

  /** Goes to a record: time, place and details. */
  async visit(id: string): Promise<void> {
    const detail = await api.record(id);
    this.index.records.set(id, detail.summary);
    this.clock.pause();
    if (detail.record.components['x-scene'] !== undefined) return this.stage(detail);
    const { start, end, at } = detail.summary;
    this.glideWindow(around(start, Math.max(20, Math.min(365 * 60, (end - start) * 4))));
    this.clock.seek(start + Math.min(0.5, (end - start) / 2));
    this.select(id);
    if (at) this.fly({ center: at, zoom: Math.max(this.map.getZoom(), 4.4) });
  }

  fly(view: View, seconds = 2.6): void {
    const target = {
      center: view.center,
      zoom: view.zoom,
      pitch: view.pitch ?? 0,
      bearing: view.bearing ?? 0,
      padding: this.#room(view.zoom),
    };
    this.#flight = { view, until: performance.now() + seconds * 1000 };
    this.#reach(view.zoom);
    if (this.#frame.still) this.map.jumpTo(target);
    else this.map.flyTo({ ...target, duration: seconds * 1000, curve: 1.25, essential: true });
  }

  /** Is there at once, without a flight. */
  place(view: View): void {
    this.#reach(view.zoom);
    this.map.jumpTo(view);
  }

  /** Goes to a gate of the scene and keeps the direction in which one looks. */
  approach(center: [number, number], zoom = 13.4): void {
    const { map } = this;
    this.fly(
      {
        center,
        zoom: Math.max(map.getZoom(), zoom),
        pitch: Math.max(map.getPitch(), 50),
        bearing: map.getBearing(),
      },
      1.8,
    );
  }

  /** The way to a scene begins before the scene has been loaded. */
  #reach(zoom: number): void {
    if (zoom <= NEAREST.anywhere) return;
    const nearest = zoom > NEAREST.scene ? NEAREST.houses : NEAREST.scene;
    if (nearest > this.map.getMaxZoom()) this.map.setMaxZoom(nearest);
  }

  /** Keeps the subject in the part of the map that no text covers. */
  setInset(side: 'left' | 'right' | null): void {
    const { clientWidth: width, clientHeight: height } = this.map.getContainer();
    const wide = width > 900;
    const text = Math.min(480, width * 0.34);
    this.#padding = {
      top: 0,
      bottom: wide ? 90 : side ? height * 0.36 : 60,
      left: wide && side === 'left' ? text : 0,
      right: wide && side === 'right' ? text : 0,
    };
    const rest = (this.#flight?.until ?? 0) - performance.now();
    // Changing the padding would end a running flight, so continue it instead.
    if (this.#flight && rest > 100) this.fly(this.#flight.view, rest / 1000);
    else if (!this.#showcase)
      this.map.easeTo({ padding: this.#padding, duration: this.#frame.still ? 0 : 700 });
  }

  /** Where the text of a story begins, or that there is none. */
  setText(top: number | null): void {
    this.#telling = top;
    const rest = (this.#flight?.until ?? 0) - performance.now();
    // The page has its height only when the way to its place has already begun.
    if (this.#flight && rest > 100 && this.#room(this.#flight.view.zoom) !== this.#padding)
      this.fly(this.#flight.view, rest / 1000);
  }

  /** On a phone the text of a story is long, and a single street must not disappear under it. */
  #room(zoom: number) {
    const { clientWidth: width, clientHeight: height } = this.map.getContainer();
    const text = this.#telling;
    // Neither may a mountain that breaks out, although it is seen from further away.
    const near = zoom > NEAREST.anywhere || this.closer(this.marks.highlight ?? undefined) > 0;
    if (width > 900 || text === null || !near) return this.#padding;
    return { ...this.#padding, top: 60, bottom: Math.max(this.#padding.bottom, height - text) };
  }

  /** What is free on board, between the instruments, the date and the text of a story. */
  #berth() {
    const { left, right } = this.#padding;
    const { clientWidth: width, clientHeight: height } = this.map.getContainer();
    const text = this.#telling;
    if (width > 900) return { top: 56, bottom: text === null ? 190 : 110, left, right };
    if (text === null) return { top: 185, bottom: 190, left: 0, right: 0 };
    return { top: 125, bottom: height - text, left: 0, right: 0 };
  }

  /** The part of the map that carries text of the interface, in pixels. */
  setCover(box: Box | null): void {
    this.#cover = box;
  }

  /** Views are composed for a screen of 1440 by 900; this adapts them to the space there is. */
  fitZoom(zoom: number): number {
    const { clientWidth: width, clientHeight: height } = this.map.getContainer();
    const { left, right, bottom } = this.#padding;
    const factor = Math.min((width - left - right) / 960, (height - bottom) / 810);
    return zoom + Math.max(-1.7, Math.min(0.7, Math.log2(factor)));
  }

  /** The start page: the globe turns while all of history passes by. */
  showcase(on: boolean): void {
    this.#showcase = on;
    if (!on) return;
    this.disembark();
    this.select(null);
    this.setFlat(false);
    this.setWindow(this.manifest.extent);
    this.clock.setLoop(null);
    this.clock.setRate(365.25 * 42);
    this.clock.seek(fromGregorian(-549));
    this.setInset('left');
    this.map.jumpTo({
      center: [22, 24],
      zoom: this.fitZoom(2.35),
      pitch: 0,
      bearing: 0,
      padding: this.#padding,
    });
    if (!this.#frame.still) this.clock.play();
  }

  /** From the start page into free exploration, without a jump. */
  settle(): void {
    this.clock.pause();
    this.fly({ center: [this.map.getCenter().lng, 28], zoom: this.fitZoom(2.35) }, 1.4);
  }

  openChapter(id: string): void {
    const chapter = this.manifest.presentation.chapters.find((c) => c.id === id);
    if (!chapter) return;
    const { start, end } = parseSpan(chapter.time);
    const from = start.earliest;
    const to = end?.latest ?? from + 1;
    this.select(null);
    this.focusTime((from + to) / 2, (to - from) * 1.25);
    this.autoRate.set(true);
    this.clock.seek(from);
    this.fly({ center: chapter.center, zoom: this.fitZoom(chapter.zoom) });
    this.clock.play();
  }

  /** The next or previous event that is important enough for the current scale. */
  step(direction: 1 | -1): void {
    const passage = this.#passage;
    if (passage?.aboard) {
      const t = passage.seconds(this.clock.now);
      const times = passage.log.map((entry) => entry.t);
      const next =
        direction === 1 ? times.find((x) => x > t + 0.5) : times.findLast((x) => x < t - 3);
      if (next === undefined) return;
      this.clock.seek(passage.instant(next));
      this.#carry();
      return;
    }
    const { start, end } = this.window.get();
    const least = this.marks.least(end - start, 9);
    const { now } = this.clock;
    let best: RecordSummary | null = null;
    for (const r of this.index.records.values()) {
      const chosen = r.id === this.selection.get();
      if (!r.at || chosen || r.salience < least || this.marks.styleOf(r.kind).mark === 'none')
        continue;
      const ahead = (r.start - now) * direction;
      if (ahead <= 1e-6 && !(ahead === 0 && direction === 1)) continue;
      if (!best || ahead < (best.start - now) * direction) best = r;
    }
    if (!best?.at) return;
    this.clock.pause();
    this.clock.seek(best.start);
    if (best.start < start || best.start > end) this.glideWindow(around(best.start, end - start));
    this.select(best.id);
    this.fly({ center: best.at, zoom: Math.max(this.map.getZoom(), 3) }, 1.8);
  }

  eraName(locale: Locale): string {
    const { name } = this.#eras.at(this.clock.now);
    return name[locale] ?? name.en;
  }
  /** The stretches of time for which there is weather. */
  get weatherPeriods(): TimeWindow[] {
    return this.manifest.assets.flatMap(({ type, start, end }) =>
      type === 'weather' && start !== null && end !== null ? [{ start, end }] : [],
    );
  }

  // The window of the timeline --------------------------------------------

  /** Shows a stretch of time around a moment on the timeline. */
  focusTime(center: Instant, span: number): void {
    this.setWindow(around(center, span));
  }
  setWindow(window: TimeWindow): void {
    this.#travel = null;
    this.window.set(fit(window, this.manifest.extent, this.#shortest));
  }
  get #shortest(): number {
    return this.#boarding ? ABOARD : SHORTEST;
  }
  /** Changes the window so that the eye can follow. */
  glideWindow(window: TimeWindow): void {
    const from = this.window.get();
    const to = fit(window, this.manifest.extent, this.#shortest);
    const way = Math.abs(to.start + to.end - from.start - from.end) / 2;
    // From one century into another there is nothing to follow.
    const far = way > 4 * Math.max(spanOf(from), spanOf(to));
    if (this.#frame.still || far) this.setWindow(to);
    else this.#travel = { from, to, elapsed: 0 };
  }
  /** Where the window is going, or where it is. */
  get aim(): TimeWindow {
    return this.#travel?.to ?? this.window.get();
  }

  /**
   * Shows more or less time by hand. What is on the screen is what the map shows, so the needle
   * comes along when its place falls out of the window.
   */
  resizeWindow(window: TimeWindow, glide = false): void {
    if (glide) this.glideWindow(window);
    else this.setWindow(window);
    this.#carry();
  }
  zoom(factor: number, center = this.#focus, glide = false): void {
    this.resizeWindow(zoomed(this.aim, factor, center), glide);
  }
  /** One step of the zoom, to the next round span. */
  zoomStep(direction: 'in' | 'out'): void {
    const span = nextSpan(spanOf(this.aim), direction, this.#shortest);
    if (span === null) this.resizeWindow(this.manifest.extent, true);
    else this.zoom(span / spanOf(this.aim), this.#focus, true);
  }
  /** What stays in its place when nobody points at anything: the needle, if it can be seen. */
  get #focus(): Instant {
    const { start, end } = this.aim;
    const { now } = this.clock;
    return now >= start && now <= end ? now : (start + end) / 2;
  }

  /** Moves through time by hand: the scale passes below the needle, and the map follows. */
  shift(days: number): void {
    const { start, end } = this.window.get();
    this.setWindow({ start: start + days, end: end + days });
    // A period that is being repeated holds the needle.
    if (!this.clock.state.get().loop) this.clock.seek(this.clock.now + days);
    this.#carry();
  }
  /** Goes to another window. The needle has the same place in it as before. */
  leaf(window: TimeWindow): void {
    const { start, end } = this.aim;
    const share = (this.clock.now - start) / (end - start);
    this.glideWindow(window);
    this.clock.seek(this.aim.start + share * spanOf(this.aim));
    this.#carry();
  }

  /** Plays a period over and over, and shows it with both ends inside of the window. */
  repeat(period: TimeWindow | null): void {
    if (!period) {
      this.clock.setLoop(null);
      return;
    }
    const { extent } = this.manifest;
    const loop = {
      start: Math.max(period.start, extent.start),
      end: Math.min(period.end, extent.end),
    };
    this.clock.setLoop(loop);
    if (this.clock.now < loop.start || this.clock.now > loop.end) this.clock.seek(loop.start);
    this.glideWindow(around((loop.start + loop.end) / 2, spanOf(loop) * 1.12));
  }

  #carry(): void {
    if (this.clock.state.get().loop) return;
    const { start, end } = this.aim;
    const { now } = this.clock;
    // Not quite to the edge, where half of it would be cut off.
    const inset = (end - start) * 0.01;
    if (now < start) this.clock.seek(start + inset);
    else if (now > end) this.clock.seek(end - inset);
  }

  /** Unrolls the globe into a map and back. */
  setFlat(flat: boolean): void {
    if (flat === this.flat.get()) return;
    this.flat.set(flat);
    if (!this.ready.get()) return;
    const settle = (): void => {
      this.map.setProjection({ type: flat ? 'mercator' : 'globe' });
    };
    if (this.#frame.still) {
      settle();
      return;
    }
    const begun = performance.now();
    const step = (): void => {
      const x = Math.min(1, (performance.now() - begun) / 1100);
      const eased = x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2;
      if (x === 1) {
        settle();
        return;
      }
      const t = flat ? eased : 1 - eased;
      this.map.setProjection({
        type: ['vertical-perspective', 'mercator', Math.max(0.001, Math.min(0.999, t))],
      });
      requestAnimationFrame(step);
    };
    if (flat) this.map.easeTo({ pitch: 0, bearing: 0, duration: 1100 });
    step();
  }

  setLayer(name: LayerName, visible: boolean): void {
    this.layers.update((layers) => ({ ...layers, [name]: visible }));
  }

  // Frame loop --------------------------------------------------------------

  #tick = (at: number): void => {
    if (!this.#running) return;
    requestAnimationFrame(this.#tick);
    const elapsed = Math.max(0, (at - this.#last) / 1000);
    const dt = Math.min(0.1, elapsed);
    this.#last = at;
    this.#advance(dt);
    const { start, end } = this.window.get();
    if (this.autoRate.get() && !this.#showcase) {
      const rate = (end - start) / 50;
      if (Math.abs(rate / this.clock.state.get().rate - 1) > 0.02) this.clock.setRate(rate);
    }
    this.clock.tick(dt);
    this.#keepPace();
    if (this.#showcase && !this.#frame.still && this.ready.get()) this.#turn(dt);
    const changed = this.clock.now !== this.#frame.now;
    this.#frame = {
      ...this.#frame,
      now: this.clock.now,
      speed: this.clock.speed,
      dt,
      wall: this.#frame.wall + dt,
      zoom: this.map.getZoom(),
      ratio: this.map.getPixelRatio(),
      span: end - start,
    };
    for (const listener of this.#frameListeners) listener(this.#frame);
    if (!this.ready.get()) return;

    const passage = this.#passage;
    if (passage?.visible || passage?.aboard) {
      passage.update(this.#frame, elapsed, this.#berth(), this.locale.get());
      if (passage.covers) {
        if (changed) this.#follow(dt);
        if (this.#frame.wall >= this.#labelsDue) {
          this.#labelsDue = this.#frame.wall + 0.05;
          this.time.set(this.clock.now);
          passage.measure(this.clock.now);
        }
        // Below it nobody sees the map.
        return;
      }
    }
    let animating = changed;
    for (const layer of this.#order) animating = layer.update(this.#frame) || animating;
    if (changed) this.#follow(dt);
    // Whoever rushes through the centuries does not need every event on the way.
    const rush = Math.abs(start - this.#seen) > (end - start) * dt * 5;
    this.#seen = start;
    if (!rush) this.index.request(Math.min(start, this.clock.now), Math.max(end, this.clock.now));
    this.#loadAssets();
    if (this.#frame.wall >= this.#labelsDue) {
      this.#labelsDue = this.#frame.wall + 0.05;
      this.time.set(this.clock.now);
      this.#applyEra(false);
      this.#stage();
      this.#updateLabels();
    }
    const moving = this.clock.moving || this.map.isMoving();
    const ratio = this.#quality.measure(elapsed, moving, window.devicePixelRatio);
    if (ratio !== this.map.getPixelRatio()) this.map.setPixelRatio(ratio);
    if (animating) this.map.triggerRepaint();
  };

  #turn(dt: number): void {
    const { lng, lat } = this.map.getCenter();
    this.map.jumpTo({ center: [lng + dt * 2.4, lat] });
    if (!this.clock.moving) {
      this.clock.seek(fromGregorian(-2999));
      this.clock.play();
    }
  }

  #advance(dt: number): void {
    if (!this.#travel) return;
    this.#travel.elapsed += dt;
    const { from, to, elapsed } = this.#travel;
    const x = Math.min(1, elapsed / TRAVEL);
    this.window.set(between(from, to, 1 - (1 - x) ** 3));
    if (x === 1) this.#travel = null;
  }

  /** Keeps the needle in view while time runs. */
  #follow(dt: number): void {
    if (!this.clock.moving) return;
    const { start, end } = this.window.get();
    const { now } = this.clock;
    const span = end - start;
    const lag = now - start - span * 0.78;
    let shift = 0;
    // Gently, because the needle may have been much further to the right when time began to run.
    if (lag > 0 && end < this.manifest.extent.end)
      shift = Math.max(lag * Math.min(1, dt * 6), now - end + span * 0.02);
    else if (now < start) shift = now - start - span * 0.2;
    if (shift === 0) return;
    this.window.set(
      fit({ start: start + shift, end: end + shift }, this.manifest.extent, this.#shortest),
    );
  }

  #mount(layer: Layer): void {
    layer.attach?.(this.map, this.map.painter.context.gl as WebGL2RenderingContext);
    this.map.addLayer(
      {
        id: `atlas-${layer.id}`,
        type: 'custom',
        renderingMode: '2d',
        ...(layer.prerender
          ? {
              prerender: (gl, args) =>
                layer.prerender?.(gl as WebGL2RenderingContext, args, this.#frame),
            }
          : {}),
        render: (gl, args) => layer.render?.(gl as WebGL2RenderingContext, args, this.#frame),
      },
      layer.below,
    );
  }

  #translate(): void {
    if (!this.ready.get()) return;
    this.map.setLayoutProperty('label-sea', 'text-field', ['get', this.locale.get()]);
    this.#stale = { states: true, marks: true };
  }

  #showLayers(): void {
    const on = this.layers.get();
    for (const name of Object.keys(on) as LayerName[]) this[name].visible = on[name];
    // A story can arrive before the map, which refuses every change until it has loaded.
    if (!this.ready.get()) return;
    for (const id of ['label-people', 'label-state']) this.#show(id, on.territories);
    for (const id of ['mark', 'mark-room']) this.#show(id, on.marks);
    for (const id of ['unit']) this.#show(id, on.movements);
    for (const id of ['town', 'town-dot']) this.#show(id, on.fronts);
    this.map.triggerRepaint();
  }

  #show(id: string, visible: boolean): void {
    this.map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none');
  }

  #applyEra(force: boolean): void {
    const era = this.#eras.at(this.clock.now);
    if (era.key === this.#era && !force) return;
    this.#era = era.key;
    paintEra(this.map, era.colors);
    this.territories.ink = era.raw.ink;
    this.atmosphere.halo = era.raw.halo;
  }

  // Data that is only needed near its time ----------------------------------

  #near(asset: AssetInfo): boolean {
    const { start, end } = this.window.get();
    if (asset.start === null || asset.end === null || end - start > 365 * 40) return false;
    return asset.start < end && asset.end > start;
  }

  #loadAssets(): void {
    for (const asset of this.manifest.assets) {
      if (this.#loaded.has(asset.id) || !this.#near(asset)) continue;
      if (asset.type === 'front') {
        this.#loaded.add(asset.id);
        void this.#loadFront(asset).catch(() => this.#loaded.delete(asset.id));
      } else if (asset.type === 'weather' && this.layers.get().weather) {
        this.#loaded.add(asset.id);
        void api
          .pack<WeatherMeta>(asset)
          .then((pack) => this.weather.addPeriod(pack))
          .catch(() => this.#loaded.delete(asset.id));
      } else if (asset.type === 'scene') {
        this.#loaded.add(asset.id);
        void api
          .scene(asset)
          .then((file) => this.scene.add(file))
          .catch(() => this.#loaded.delete(asset.id))
          .finally(() => this.#ended.add(asset.id));
      }
    }
  }

  /** A scene that will be there soon, or a flight that is on its way to one. */
  #awaiting(): boolean {
    if (performance.now() < (this.#flight?.until ?? 0)) return true;
    const { now } = this.clock;
    return this.manifest.assets.some(
      ({ type, id, start, end }) =>
        type === 'scene' && !this.#ended.has(id) && now >= (start ?? now) && now < (end ?? now),
    );
  }
  /** Scenes that have arrived, or never will. */
  #ended = new Set<string>();

  #staged: SceneFile | null = null;
  #ground = '';
  /** Puts the ground of a scene under it, and lets visitors come closer than elsewhere. */
  #stage(): void {
    const { active } = this.scene;
    const { map } = this;
    this.staged.set(active !== null && map.getZoom() > CLOSE);
    this.lit.set(this.staged.get() && (active?.scene.gates.length ?? 0) > 0);
    const close = active?.outbreak || active?.fire || active?.eruption ? active : null;
    const houses = map.getZoom() > (active?.eruption ? FAR + 0.6 : HOUSES) ? close : null;
    this.quarter.set(houses);
    this.marks.staged = (this.staged.get() || houses) && active ? active.record : null;
    if (!this.aboard.get()) this.zone.set(((this.staged.get() || houses) && active?.clock) || null);
    if (!houses && !this.#awaiting()) {
      if (this.sceneView.get() !== NO_VIEW) this.sceneView.set(NO_VIEW);
      if (this.clue.get()) this.clue.set(null);
    }
    // Seen from across a bay, borders that were drawn for a continent would only be in the way.
    this.territories.there = active?.eruption ? 1 - smooth(FAR, FAR + 0.7, map.getZoom()) : 1;
    if (active) this.#reach(close ? NEAREST.houses : NEAREST.scene);
    else if (map.getMaxZoom() > NEAREST.anywhere && !this.#awaiting()) {
      // Without a scene there is nothing to see from so close by.
      if (map.getZoom() <= NEAREST.anywhere) map.setMaxZoom(NEAREST.anywhere);
      else if (!map.isMoving())
        map.easeTo({ zoom: NEAREST.anywhere - 0.1, duration: this.#frame.still ? 0 : 1200 });
    }
    if (active && active !== this.#staged) {
      this.#staged = active;
      (this.map.getSource('ground') as GeoJSONSource | undefined)?.setData(active.ground);
    }
    const { now, speed } = this.clock;
    const ground = this.scene.ground(now);
    const { lng, lat } = map.getCenter();
    // When days fly by, day and night would only flicker.
    const blur = Math.min(1, speed / 0.4);
    const dark = active ? darkness(now, lng, lat) * (1 - blur) + 0.5 * blur : 0;
    const shade = Math.round(dark * 40) / 40;
    const key = JSON.stringify([ground, shade]);
    if (key !== this.#ground) {
      this.#ground = key;
      paintGround(map, ground, shade);
    }
  }

  async #loadFront(asset: AssetInfo): Promise<void> {
    const pack = await api.pack<FrontMeta>(asset);
    this.#fronts.push({ pack, meta: pack.meta });
    this.fronts.setFronts(this.#fronts.map((f) => f.pack));
    const { places, start, end } = pack.meta;
    for (const { name, at, t, before, after } of places) {
      let town = this.#towns.get(name);
      if (!town) {
        town = { name, at, spans: [], holders: [{ t: -Infinity, color: before }] };
        this.#towns.set(name, town);
      }
      // Some places changed hands twice within weeks.
      town.spans.push([start, end]);
      town.holders = [...town.holders, { t, color: after }].sort((a, b) => a.t - b.t);
    }
    this.#taken = -1;
  }

  #loadTracks(): void {
    for (const record of this.index.records.values()) {
      if (!record.has.includes('track') || this.#loaded.has(record.id)) continue;
      this.#loaded.add(record.id);
      void api.record(record.id).then((detail) => {
        this.#tracks.push(detail);
        this.movements.setTracks(this.#tracks, this.manifest.presentation.actors);
      });
    }
  }

  // Labels and pointing -------------------------------------------------------

  #showsPeoples(): 'early' | 'indigenous' | null {
    if (!this.territories.visible) return null;
    const view = this.map.getBounds();
    const seen = this.territories.active.some(({ entity, labels: [label] }) => {
      if (!entity.people || !label) return false;
      const at: [number, number] = [label[0], label[1]];
      return this.marks.facing(at) && view.contains(fromMercator(...at));
    });
    if (!seen) return null;
    // Nobody is called indigenous before others came from across the sea.
    return this.clock.now < COLUMBUS ? 'early' : 'indigenous';
  }

  #updateLabels(): void {
    const locale = this.locale.get();
    const quick = this.clock.speed > 365 * 5;
    // Laying out text is the most expensive step; during fast playback less often is enough.
    if (this.#stale.states && (!quick || this.#frame.wall % 0.3 < 0.05)) {
      this.#stale.states = false;
      this.#setPoints('states', stateLabels(this.territories.active, locale));
    }
    this.peopled.set(this.#showsPeoples());
    if (this.#stale.marks || this.happenings.get().length > 0) {
      if (this.#stale.marks && (!quick || this.#frame.wall % 0.3 < 0.05)) {
        this.#stale.marks = false;
        const shown = [...this.marks.shown].reverse();
        this.#setPoints(
          'marks',
          shown.map(({ record }) => ({
            at: record.at as [number, number],
            properties: {
              id: record.id,
              name: record.title[locale] ?? record.title.en,
              salience: record.salience,
              weight: weight(record, this.clock.now, this.marks.highlight),
            },
          })),
        );
        const near = (m: (typeof shown)[number]) =>
          this.marks.facing(m.mercator) &&
          this.map.getBounds().contains(m.record.at as [number, number])
            ? 1
            : 0;
        this.happenings.set(
          shown
            .sort((a, b) => near(b) - near(a))
            .slice(0, 6)
            .map(({ record, opacity }) => ({ record, opacity })),
        );
      }
    }
    const now = this.clock.now;
    const towns = [...this.#towns.values()].filter(({ spans }) =>
      spans.some(([start, end]) => now >= start - 40 && now <= end + 3),
    );
    const taken = towns.reduce(
      (n, t) => n + t.holders.filter((h) => h.t <= now).length,
      towns.length * 1000,
    );
    if (taken !== this.#taken) {
      this.#taken = taken;
      this.#setPoints(
        'towns',
        towns.map(({ name, at, holders }) => ({
          at,
          properties: {
            id: name,
            name,
            color: holders.findLast((h) => h.t <= now)?.color ?? '#ffffff',
          },
        })),
      );
    }
    this.#setPoints(
      'units',
      this.movements.visible
        ? this.movements.heads.map(({ id, title, mercator }) => ({
            at: fromMercator(...mercator),
            properties: { id, name: title[locale] ?? title.en, color: '#ffeeda' },
          }))
        : [],
    );
    const gates = this.staged.get() ? this.scene.gates(now) : [];
    const news = gates.map(({ since, state }) => `${since}${state}`).join();
    if (news !== this.#news) {
      this.#news = news;
      this.gates.set(gates);
    }
    this.#setPoints(
      'gates',
      gates.map((gate) => ({
        at: gate.at,
        properties: {
          id: gate.name.en,
          name: gate.name[locale] ?? gate.name.en,
          clock: gate.state === 'open' ? gateClock(gate, now, locale) : '',
          state: gate.state,
        },
      })),
    );
    this.#setPoints(
      'landmarks',
      this.scene.landmarks(now).map(({ name, at, tone, above, note }) => ({
        at,
        properties: {
          id: name.en,
          tone,
          above: above ?? false,
          name: [name, note]
            .map((text) => text?.[locale] ?? text?.en ?? '')
            .join('\n')
            .trim(),
        },
      })),
    );
    this.#uncover();
  }

  /** Two texts on top of each other are both lost, so the names of the map give way. */
  #uncover(): void {
    const covered = new Map<string, { source: string; id: string }>();
    if (this.#cover) {
      const { left, top, right, bottom } = this.#cover;
      const box: [[number, number], [number, number]] = [
        [left, top],
        [right, bottom],
      ];
      for (const { source, id } of this.map.queryRenderedFeatures(box, { layers: NAMES }))
        covered.set(`${source} ${id}`, { source, id: String(id) });
    }
    for (const [key, feature] of this.#covered)
      if (!covered.has(key)) this.map.setFeatureState(feature, { covered: false });
    for (const [key, feature] of covered)
      if (!this.#covered.has(key)) this.map.setFeatureState(feature, { covered: true });
    this.#covered = covered;
  }

  #points = new Map<string, string>();
  #setPoints(
    source: string,
    points: { at: number[]; properties: Record<string, unknown> }[],
  ): void {
    const features = points.map(({ at, properties }) => ({
      type: 'Feature' as const,
      properties,
      geometry: { type: 'Point' as const, coordinates: at },
    }));
    const text = JSON.stringify(features);
    if (this.#points.get(source) === text) return;
    this.#points.set(source, text);
    (this.map.getSource(source) as GeoJSONSource | undefined)?.setData({
      type: 'FeatureCollection',
      features,
    });
  }

  #markAt(x: number, y: number) {
    let best = null;
    let distance = 22;
    for (const mark of this.marks.visible ? this.marks.shown : []) {
      if (!this.marks.facing(mark.mercator)) continue;
      const p = this.map.project(mark.record.at as [number, number]);
      const d = Math.hypot(p.x - x, p.y - y) - mark.record.salience;
      if (d < distance) [distance, best] = [d, mark];
    }
    return best;
  }

  #point(x: number, y: number): void {
    if (this.map.isMoving()) {
      this.hover.set(null);
      return;
    }
    const locale = this.locale.get();
    const mark = this.#markAt(x, y);
    this.map.getCanvas().style.cursor = mark || this.#clueAt(x, y) ? 'pointer' : '';
    if (mark) {
      const kind = this.manifest.kinds[mark.record.kind]?.label;
      this.hover.set({
        x,
        y,
        title: mark.record.title[locale] ?? '',
        detail: kind?.[locale] ?? '',
      });
      return;
    }
    const { clientWidth: width, clientHeight: height } = this.map.getContainer();
    const house = this.scene.houseAt(x / width, y / height, 14 / width);
    if (house) {
      this.hover.set({ x, y, title: house.street, detail: houseDetail(house, locale) });
      return;
    }
    const building = this.scene.buildingAt(x / width, y / height, 14 / width);
    if (building) {
      const { name, burnt } = building;
      const text = burnt
        ? { de: 'Abgebrannt', en: 'Burned down' }
        : { de: 'Blieb stehen', en: 'Was spared' };
      this.hover.set({ x, y, title: name[locale] ?? name.en, detail: text[locale] });
      return;
    }
    const find = this.scene.findAt(x / width, y / height, 14 / width, this.clock.now);
    if (find) {
      const { name, people, text } = find;
      const count = {
        de: people === 1 ? 'Mensch' : 'Menschen',
        en: people === 1 ? 'person' : 'people',
      };
      const title = `${name[locale] ?? name.en} · ${people} ${count[locale]}`;
      this.hover.set({ x, y, title, detail: text?.[locale] ?? '' });
      return;
    }
    const monument = this.scene.monumentAt(x / width, y / height, 14 / width);
    if (monument) {
      this.hover.set({ x, y, title: monument[locale] ?? monument.en, detail: '' });
      return;
    }
    const { lng, lat } = this.map.unproject([x, y]);
    const [mx, my] = toMercator(lng, lat);
    const front = this.layers.get().fronts
      ? this.fronts.controllerAt(mx, my, this.clock.now)
      : null;
    // Land that was won back is not occupied.
    if (!front || front.regains) {
      this.hover.set(null);
      return;
    }
    const entity = holderOf(this.territories.active, front.actor);
    const text = { de: 'Besetzt', en: 'Occupied' }[locale];
    this.hover.set(entity ? { x, y, title: entity.name[locale] ?? '', detail: text } : null);
  }
}

/** Reads and writes the address bar, so that every view can be shared. */
export const permalink = {
  read(): {
    time?: Instant;
    span?: number;
    view?: View;
    record?: string;
    flat?: boolean;
    story?: string;
    locale?: Locale;
    /** Seconds since a scene beside the map began. */
    fly?: number;
  } {
    const p = new URLSearchParams(location.hash.slice(1));
    const [lat, lon, zoom] = (p.get('at') ?? '').split(',').map(Number);
    let time: Instant | undefined;
    try {
      const t = p.get('t');
      if (t) time = parseSpan(t).start.earliest;
    } catch {
      // A broken link should still open the atlas.
    }
    const ok = [lat, lon, zoom].every((n) => Number.isFinite(n)) && p.has('at');
    return {
      ...(time !== undefined ? { time } : {}),
      ...(Number(p.get('s')) > 0 ? { span: Number(p.get('s')) } : {}),
      ...(ok ? { view: { center: [lon as number, lat as number], zoom: zoom as number } } : {}),
      ...(p.get('r') ? { record: p.get('r') as string } : {}),
      ...(p.get('map') === 'flat' ? { flat: true } : {}),
      ...(/^\d+:\d\d:\d\d$/.test(p.get('fly') ?? '')
        ? { fly: secondsOf(p.get('fly') as string) }
        : {}),
      ...(p.get('story') ? { story: p.get('story') as string } : {}),
      ...(p.get('lang') === 'de' || p.get('lang') === 'en'
        ? { locale: p.get('lang') as Locale }
        : {}),
    };
  },
  write(atlas: Atlas, iso: string, span: number): void {
    const { lng, lat } = atlas.map.getCenter();
    const zoom = atlas.map.getZoom();
    // Between streets the second decimal is one block of houses too coarse.
    const digits = zoom > CLOSE ? 4 : 2;
    const parts = [
      `t=${iso}`,
      `s=${span.toFixed(span < 2 ? 2 : span < 10 ? 1 : 0)}`,
      `at=${lat.toFixed(digits)},${lng.toFixed(digits)},${zoom.toFixed(2)}`,
    ];
    if (atlas.flat.get()) parts.push('map=flat');
    const browser = navigator.language.toLowerCase().startsWith('de') ? 'de' : 'en';
    if (atlas.locale.get() !== browser) parts.push(`lang=${atlas.locale.get()}`);
    const ship = atlas.aboard.get();
    const id = ship?.file.record ?? atlas.selection.get();
    if (id) parts.push(`r=${id}`);
    if (atlas.since !== null) parts.push(`fly=${missionTime(atlas.since)}`);
    history.replaceState(null, '', `#${parts.join('&')}`);
  },
};
