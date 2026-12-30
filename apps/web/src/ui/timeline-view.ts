import type { Instant, Locale } from '@atlas/chronology';
import type { RecordSummary } from '@atlas/format';
import type { Atlas } from '../engine/atlas.ts';
import { weight } from '../engine/labels.ts';
import type { Frame } from '../engine/layer.ts';
import { spanOf, type TimeWindow } from '../engine/window.ts';
import { Navigator } from './navigator.ts';
import { edges } from './periods.ts';
import { CET, type Local, resolutionFor, short, ticks } from './time.ts';

/** Heights from the bottom up: the strip with all of history, then the scale. Events get the rest. */
const STRIP = 32;
const SCALE = 26;
/** Width of a handle at the frame on the strip. */
const GRIP = 14;
const FONT = '"Archivo Variable", sans-serif';
const INK = '241, 237, 227';
const RED = '#ff5a3c';
const LIGHT = '#ff7f66';
const DARK = '#190500';

type Zone = 'events' | 'scale' | 'needle' | 'loop' | 'start' | 'end' | 'frame' | 'strip';
type Edge = 'start' | 'end';

type Drag =
  /** The needle follows the hand. `offset` is where the hand took hold of it. */
  | { type: 'scrub'; from: number; offset: number; moved: boolean; hit: RecordSummary | null }
  /** The scale is pulled along below the needle, and runs on when it is let go. */
  | { type: 'pan'; from: number; moved: boolean; speed: number; at: number }
  | { type: 'frame'; grab: number }
  /** One edge of the frame. The other one stays where it was, `hold`. */
  | { type: 'stretch'; edge: Edge; grab: number; hold: number }
  | { type: 'loop'; edge: Edge }
  | { type: 'select'; from: Instant }
  | { type: 'pinch'; distance: number; window: TimeWindow; center: number };

/**
 * The time axis: a detailed part to work in, and below it all of history as a strip with a frame
 * around what the detailed part shows. Drawn by hand on a canvas because it changes with every
 * frame while time runs.
 */
export class TimelineView {
  #canvas: HTMLCanvasElement;
  #atlas: Atlas;
  #width = 0;
  #height = 0;
  /** Left and right of the strip, so that its handles never touch the edge of a phone. */
  #inset = 0;
  #drag: Drag | null = null;
  #pointers = new Map<number, number>();
  /** Time was running when the hand came, so it goes on afterwards. */
  #resume = false;
  /** Pixels per second at which the scale still moves after it was let go. */
  #coast = 0;
  /** Pixels by which the frame is out of its place, see `Navigator`. */
  #slip = 0;
  /** The last click opened an event. A second one right after it does not mean the timeline. */
  #opened = 0;
  #hover: { x: number; zone: Zone; hit: RecordSummary | null } | null = null;
  #labels: { x: number; y: number; w: number; record: RecordSummary }[] = [];
  #drawn = '';
  #cleanup: (() => void)[] = [];
  #density: { sums: number[]; most: number; width: number } | null = null;

  constructor(canvas: HTMLCanvasElement, atlas: Atlas) {
    this.#canvas = canvas;
    this.#atlas = atlas;
    const observer = new ResizeObserver(() => this.#resize());
    observer.observe(canvas);
    const on = <K extends keyof HTMLElementEventMap>(
      type: K,
      f: (e: HTMLElementEventMap[K]) => void,
    ) => {
      canvas.addEventListener(type, f, { passive: false });
      this.#cleanup.push(() => canvas.removeEventListener(type, f));
    };
    on('pointerdown', this.#down);
    on('pointermove', this.#move);
    on('pointerup', this.#up);
    on('pointercancel', this.#up);
    on('pointerleave', () => {
      this.#hover = null;
    });
    on('dblclick', this.#double);
    on('wheel', this.#wheel);
    this.#cleanup.push(
      () => observer.disconnect(),
      atlas.onFrame((frame) => {
        this.#advance(frame);
        this.#draw();
      }),
    );
    this.#resize();
  }

  dispose(): void {
    for (const f of this.#cleanup) f();
  }

  #resize(): void {
    const ratio = Math.min(2, devicePixelRatio);
    const { width, height } = this.#canvas.getBoundingClientRect();
    this.#width = width;
    this.#height = height;
    this.#inset = Math.max(16, Math.min(36, innerWidth * 0.024)) + GRIP;
    this.#canvas.width = Math.round(width * ratio);
    this.#canvas.height = Math.round(height * ratio);
    this.#drawn = '';
  }

  // Coordinates --------------------------------------------------------------

  /** Where the scale begins. */
  get #base(): number {
    return this.#height - STRIP - SCALE;
  }
  #x(t: Instant): number {
    const { start, end } = this.#atlas.window.get();
    return ((t - start) / (end - start)) * this.#width;
  }
  #time(x: number): Instant {
    const { start, end } = this.#atlas.window.get();
    return start + (x / this.#width) * (end - start);
  }
  #navigator(slip = this.#slip): Navigator {
    const { window, manifest } = this.#atlas;
    return new Navigator(window.get(), manifest.extent, this.#width - 2 * this.#inset, slip);
  }

  // Input ---------------------------------------------------------------------

  #local(e: MouseEvent): [number, number] {
    const box = this.#canvas.getBoundingClientRect();
    return [e.clientX - box.left, e.clientY - box.top];
  }

  /** What lies below the pointer. A finger needs more room than a mouse. */
  #zone(x: number, y: number, finger: boolean): Zone {
    if (y > this.#height - STRIP) {
      const frame = this.#navigator();
      const at = x - this.#inset;
      const slack = finger ? 12 : 4;
      const inner = Math.min(8, frame.width / 4);
      if (at > frame.x - GRIP - slack && at < frame.x + inner) return 'start';
      if (at > frame.end - inner && at < frame.end + GRIP + slack) return 'end';
      return at > frame.x && at < frame.end ? 'frame' : 'strip';
    }
    const { now, state } = this.#atlas.clock;
    const { loop } = state.get();
    const reach = finger ? 18 : 9;
    if (loop && (['start', 'end'] as const).some((e) => Math.abs(this.#x(loop[e]) - x) < reach))
      return 'loop';
    if (y < this.#base) return 'events';
    return Math.abs(this.#x(now) - x) < (finger ? 24 : 11) ? 'needle' : 'scale';
  }

  #down = (e: PointerEvent): void => {
    if (e.button !== 0) return;
    this.#canvas.setPointerCapture(e.pointerId);
    const [x, y] = this.#local(e);
    const { clock, window } = this.#atlas;
    this.#coast = 0;
    if (this.#pointers.size === 0) this.#resume = clock.state.get().playing;
    this.#pointers.set(e.pointerId, x);
    if (this.#pointers.size === 2) {
      const [a = 0, b = 0] = this.#pointers.values();
      this.#drag = {
        type: 'pinch',
        distance: Math.max(20, Math.abs(a - b)),
        window: window.get(),
        center: (a + b) / 2,
      };
      return;
    }
    const zone = this.#zone(x, y, e.pointerType === 'touch');
    const at = x - this.#inset;
    const frame = this.#navigator();
    if (zone === 'start') {
      this.#drag = { type: 'stretch', edge: zone, grab: at - frame.x, hold: frame.end };
    } else if (zone === 'end') {
      this.#drag = { type: 'stretch', edge: zone, grab: at - frame.end, hold: frame.x };
    } else if (zone === 'frame' || zone === 'strip') {
      clock.pause();
      this.#drag = { type: 'frame', grab: zone === 'frame' ? at - frame.x : frame.width / 2 };
      if (zone === 'strip') this.#moveFrame(at);
    } else if (zone === 'loop') {
      const { loop } = clock.state.get();
      const near = (edge: Edge) => (loop ? Math.abs(this.#x(loop[edge]) - x) : 0);
      this.#drag = { type: 'loop', edge: near('start') < near('end') ? 'start' : 'end' };
    } else if (e.shiftKey) {
      this.#drag = { type: 'select', from: this.#time(x) };
    } else if (zone === 'scale') {
      clock.pause();
      this.#drag = { type: 'pan', from: x, moved: false, speed: 0, at: e.timeStamp };
    } else {
      const hit = this.#hit(x, y);
      const offset = zone === 'needle' ? this.#x(clock.now) - x : 0;
      this.#drag = { type: 'scrub', from: x, offset, moved: false, hit };
      // The first of two fingers does not mean a day. Whether a second one follows is not known yet.
      if (hit || e.pointerType === 'touch') return;
      clock.pause();
      if (offset === 0) clock.seek(this.#time(x));
    }
  };

  #move = (e: PointerEvent): void => {
    const [x, y] = this.#local(e);
    const drag = this.#drag;
    const last = this.#pointers.get(e.pointerId);
    if (last !== undefined) this.#pointers.set(e.pointerId, x);
    if (!drag) {
      if (e.pointerType === 'touch') return;
      this.#hover = { x, zone: this.#zone(x, y, false), hit: this.#hit(x, y) };
      this.#canvas.style.cursor = this.#cursor(this.#hover.zone, this.#hover.hit !== null);
      return;
    }
    if (last === undefined) return;
    const { clock } = this.#atlas;
    const at = x - this.#inset;
    if (drag.type === 'pinch') {
      const [a = 0, b = 0] = this.#pointers.values();
      const { start, end } = drag.window;
      const span = ((end - start) * drag.distance) / Math.max(20, Math.abs(a - b));
      const t = start + (drag.center / this.#width) * (end - start);
      const from = t - ((a + b) / 2 / this.#width) * span;
      this.#atlas.resizeWindow({ start: from, end: from + span });
    } else if (drag.type === 'frame') this.#moveFrame(at - drag.grab);
    else if (drag.type === 'stretch') {
      const { edge, grab, hold } = drag;
      this.#atlas.resizeWindow(this.#navigator().stretched(edge, at - grab));
      const place = this.#navigator(0);
      this.#slip = hold - (edge === 'start' ? place.end : place.x);
    } else if (drag.type === 'loop') {
      const { loop } = clock.state.get();
      if (loop) clock.setLoop(ordered({ ...loop, [drag.edge]: this.#time(x) }));
    } else if (drag.type === 'select') {
      if (Math.abs(this.#x(drag.from) - x) > 4)
        clock.setLoop(ordered({ start: drag.from, end: this.#time(x) }));
    } else {
      if (Math.abs(x - drag.from) > 3) drag.moved = true;
      if (!drag.moved) return;
      if (drag.type === 'pan') {
        this.#canvas.style.cursor = 'grabbing';
        this.#pull(x - last);
        const seconds = Math.max(0.004, (e.timeStamp - drag.at) / 1000);
        drag.speed += ((x - last) / seconds - drag.speed) * Math.min(1, seconds * 25);
        drag.at = e.timeStamp;
        return;
      }
      drag.hit = null;
      clock.pause();
      clock.seek(this.#time(x + drag.offset));
    }
  };

  #up = (e: PointerEvent): void => {
    const x = this.#pointers.get(e.pointerId);
    this.#pointers.delete(e.pointerId);
    const drag = this.#drag;
    this.#drag = null;
    if (!drag || x === undefined) return;
    const { clock } = this.#atlas;
    const click = e.type === 'pointerup';
    if (drag.type === 'scrub' && drag.hit) {
      this.#resume = false;
      if (!click) return;
      this.#opened = e.timeStamp;
      void this.#atlas.visit(drag.hit.id);
    } else if (drag.type === 'scrub') {
      if (!drag.moved && click && drag.offset === 0) clock.seek(this.#time(x));
    } else if (drag.type === 'pan') {
      // A hand that stops before it lets go wants the scale to stay.
      if (drag.moved && e.timeStamp - drag.at < 60) this.#coast = drag.speed;
      else if (!drag.moved && click) clock.seek(this.#time(x));
    } else if (drag.type === 'select') {
      const { loop } = clock.state.get();
      if (loop) this.#atlas.repeat(loop);
    }
    if (this.#resume && this.#pointers.size === 0) clock.play();
  };

  #double = (e: MouseEvent): void => {
    if (e.timeStamp - this.#opened < 700) return;
    const [x, y] = this.#local(e);
    if (y < this.#height - STRIP) this.#atlas.zoom(0.25, this.#time(x), true);
    else if (this.#zone(x, y, false) === 'frame')
      this.#atlas.resizeWindow(this.#atlas.manifest.extent, true);
  };

  #moveFrame(x: number): void {
    const { start } = this.#atlas.window.get();
    this.#atlas.shift(this.#navigator().moved(x).start - start);
  }
  /** Pulls the scale along by so many pixels. */
  #pull(pixels: number): void {
    const { start, end } = this.#atlas.window.get();
    this.#atlas.shift((-pixels / this.#width) * (end - start));
  }

  #wheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.#coast = 0;
    const [x, y] = this.#local(e);
    const lines = e.deltaMode === 1 ? 24 : 1;
    const sideways = Math.abs(e.deltaX) > Math.abs(e.deltaY);
    if (e.shiftKey || sideways) {
      this.#pull(-(sideways ? e.deltaX : e.deltaY) * lines);
      return;
    }
    // Two fingers on a touchpad arrive as a wheel with Ctrl, in much smaller steps.
    const pull = Math.max(-120, Math.min(120, e.deltaY * lines)) * (e.ctrlKey ? 0.012 : 0.0025);
    // On the strip and close to the needle, the needle is what people want to see closer.
    const { now } = this.#atlas.clock;
    const own = y > this.#height - STRIP || Math.abs(this.#x(now) - x) < 48;
    this.#atlas.zoom(Math.exp(pull), own ? now : this.#time(x), Math.abs(pull) > 0.1);
  };

  #hit(x: number, y: number): RecordSummary | null {
    const label = this.#labels.find(
      (l) => x >= l.x - 6 && x <= l.x + l.w + 6 && Math.abs(y - l.y) < 11,
    );
    return label?.record ?? null;
  }

  /** The clock and the calendar of the place that is shown. */
  get #clock(): Local {
    return this.#atlas.zone.get() ?? CET;
  }
  #cursor(zone: Zone, hit: boolean): string {
    if (zone === 'events') return hit ? 'pointer' : 'default';
    if (zone === 'scale' || zone === 'frame') return 'grab';
    return zone === 'strip' ? 'pointer' : 'ew-resize';
  }

  /** What goes on without another movement of the hand. */
  #advance({ dt, still }: Frame): void {
    const drag = this.#drag;
    if (this.#coast !== 0) {
      if (still) this.#coast = 0;
      this.#pull(this.#coast * dt);
      this.#coast *= Math.exp(-dt / 0.35);
      if (Math.abs(this.#coast) < 12) this.#coast = 0;
    }
    if (drag?.type !== 'stretch' && this.#slip !== 0) {
      this.#slip *= still ? 0 : Math.exp(-dt / 0.08);
      if (Math.abs(this.#slip) < 0.3) this.#slip = 0;
    }
    if (drag?.type === 'scrub' && drag.moved) {
      // Close to the border the axis moves on, so that one drag can reach anything.
      const [x = 0] = this.#pointers.values();
      const zone = Math.min(48, this.#width * 0.1);
      const push = x < zone ? x - zone : Math.max(0, x - this.#width + zone);
      if (push === 0) return;
      const depth = Math.min(2, Math.abs(push) / zone);
      const { start, end } = this.#atlas.window.get();
      const days = Math.sign(push) * depth ** 2 * dt * (end - start);
      this.#atlas.setWindow({ start: start + days, end: end + days });
      this.#atlas.clock.seek(this.#time(x + drag.offset));
    }
  }

  // Drawing --------------------------------------------------------------------

  #draw(): void {
    const { clock, index, selection, locale } = this.#atlas;
    const window = this.#atlas.window.get();
    const { loop } = clock.state.get();
    const key = [
      clock.now,
      window.start,
      window.end,
      index.records.size,
      selection.get(),
      locale.get(),
      this.#clock,
      loop?.start,
      loop?.end,
      this.#hover?.x,
      this.#hover?.zone,
      this.#hover?.hit?.id,
      this.#drag?.type,
      this.#slip,
    ].join();
    if (key === this.#drawn || this.#width === 0) return;
    this.#drawn = key;
    const c = this.#canvas.getContext('2d') as CanvasRenderingContext2D;
    const ratio = this.#canvas.width / this.#width;
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    c.clearRect(0, 0, this.#width, this.#height);
    const base = this.#base;
    this.#drawLoop(c, base);
    this.#drawEvents(c, base, window);
    this.#drawScale(c, base, window, locale.get());
    this.#drawStrip(c, window, locale.get());
    this.#drawNeedle(c, base);
    this.#drawHover(c, base, spanOf(window), locale.get());
  }

  #drawScale(
    c: CanvasRenderingContext2D,
    base: number,
    { start, end }: TimeWindow,
    locale: Locale,
  ): void {
    // The scale lights up where it can be pulled.
    if (this.#drag?.type === 'pan' || (!this.#drag && this.#hover?.zone === 'scale')) {
      c.fillStyle = `rgba(${INK}, 0.07)`;
      c.fillRect(0, base, this.#width, SCALE);
    }
    c.fillStyle = `rgba(${INK}, 0.3)`;
    c.fillRect(0, base, this.#width, 1);
    c.font = `450 11.5px ${FONT}`;
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    for (const { t, label, major } of ticks(start, end, this.#width, 96, locale, this.#clock)) {
      const x = Math.round(this.#x(t));
      c.fillStyle = `rgba(${INK}, ${major ? 0.5 : 0.2})`;
      c.fillRect(x, base, 1, major ? 7 : 4);
      if (!label) continue;
      c.fillStyle = `rgba(${INK}, 0.66)`;
      c.fillText(label, x + 5, base + 13);
    }
  }

  #drawEvents(c: CanvasRenderingContext2D, base: number, { start, end }: TimeWindow): void {
    const { marks, index, selection } = this.#atlas;
    const visible: RecordSummary[] = [];
    for (const r of index.records.values()) {
      if (r.start <= end && r.end >= start && marks.styleOf(r.kind).mark !== 'none')
        visible.push(r);
    }
    const far = (r: RecordSummary) => Math.abs(r.start - start);
    const value = (r: RecordSummary) => weight(r, start, selection.get());
    visible.sort((a, b) => value(b) - value(a) || far(a) - far(b));

    // Long events are bars, so that a war can be seen as a stretch of time. One from edge to edge
    // says little and only takes a lane that is left over.
    const lanes: number[] = [];
    const endless = (r: RecordSummary) => Number(r.start < start && r.end > end);
    const bars = visible
      .filter((r) => this.#x(r.end) - this.#x(r.start) > 14)
      .sort((a, b) => endless(a) - endless(b) || a.start - b.start);
    for (const r of bars) {
      const [x0, x1] = [Math.max(-4, this.#x(r.start)), Math.min(this.#width + 4, this.#x(r.end))];
      let lane = lanes.findIndex((right) => right < x0 - 3);
      if (lane < 0) lane = lanes.length;
      if (lane > 3) continue;
      lanes[lane] = x1;
      c.globalAlpha = r.id === selection.get() ? 1 : 0.62;
      c.fillStyle = marks.styleOf(r.kind).color;
      c.fillRect(x0, base - 4 - lane * 4, x1 - x0, 2);
    }
    const floor = base - 3 - Math.min(4, lanes.length) * 4;

    c.globalAlpha = 1;
    for (const r of visible) {
      const x = this.#x(r.start);
      if (x < 0) continue;
      const chosen = r.id === selection.get();
      c.globalAlpha = chosen ? 1 : 0.28 + r.salience * 0.12;
      c.fillStyle = marks.styleOf(r.kind).color;
      c.fillRect(Math.round(x), floor - 2 - r.salience * 2.4, chosen ? 2 : 1, r.salience * 2.4);
    }

    // Names, most important first, wherever there is still room.
    c.textBaseline = 'middle';
    this.#labels = [];
    const rows = Math.max(1, Math.floor((floor - 24) / 17));
    const taken: [number, number][][] = Array.from({ length: rows }, () => []);
    const locale = this.#atlas.locale.get();
    const most = Math.ceil(this.#width / 70);
    for (const r of visible.slice(0, 400)) {
      if (this.#labels.length >= most) break;
      const x = Math.max(6, this.#x(r.start));
      const chosen = r.id === selection.get();
      const hovered = r.id === this.#hover?.hit?.id;
      c.font = `${chosen || hovered || r.salience > 3 ? 620 : 480} 12px ${FONT}`;
      const text = shorten(r.title[locale] ?? r.title.en, 34);
      const w = c.measureText(text).width;
      if (x + w > this.#width - 4) continue;
      const row = taken.findIndex((spans) => spans.every(([a, b]) => x + w + 14 < a || x > b));
      if (row < 0) continue;
      taken[row]?.push([x, x + w + 14]);
      const y = floor - 24 - row * 17;
      c.globalAlpha = chosen || hovered ? 1 : 0.3;
      c.fillStyle = marks.styleOf(r.kind).color;
      c.fillRect(Math.round(this.#x(r.start)), y + 7, 1, floor - y - 9 - r.salience * 2.4);
      c.globalAlpha = chosen || hovered ? 1 : 0.5 + r.salience * 0.09;
      c.fillStyle = hovered || chosen ? '#fff' : `rgb(${INK})`;
      c.textAlign = 'left';
      c.fillText(text, x, y);
      this.#labels.push({ x, y, w, record: r });
    }
    c.globalAlpha = 1;
  }

  #drawLoop(c: CanvasRenderingContext2D, base: number): void {
    const loop = this.#atlas.clock.state.get().loop;
    if (!loop) return;
    const [a, b] = [this.#x(loop.start), this.#x(loop.end)];
    c.fillStyle = 'rgba(255, 90, 60, 0.12)';
    c.fillRect(a, 0, b - a, base);
    c.fillStyle = RED;
    for (const x of [a, b]) {
      c.fillRect(x - 1, base - 26, 2, 26);
      c.beginPath();
      c.roundRect(x - 4, base - 20, 8, 14, 3);
      c.fill();
    }
  }

  #drawNeedle(c: CanvasRenderingContext2D, base: number): void {
    const x = this.#x(this.#atlas.clock.now);
    const fade = c.createLinearGradient(0, 0, 0, base);
    fade.addColorStop(0, 'rgba(255, 90, 60, 0)');
    fade.addColorStop(0.35, RED);
    c.fillStyle = fade;
    c.fillRect(x - 0.75, 0, 1.5, base);
    // Looks like something to take hold of, because it is.
    const held = this.#drag?.type === 'scrub' || (!this.#drag && this.#hover?.zone === 'needle');
    c.fillStyle = held ? LIGHT : RED;
    const middle = Math.max(8, Math.min(this.#width - 8, x));
    const [left, right, bottom] = [middle - 7, middle + 7, base + 18];
    c.beginPath();
    c.moveTo(x, base - 3);
    c.lineTo(right, base + 4);
    c.arcTo(right, bottom, middle, bottom, 3);
    c.arcTo(left, bottom, left, base + 4, 3);
    c.lineTo(left, base + 4);
    c.closePath();
    c.fill();
    c.fillStyle = DARK;
    for (const dx of [-2.5, 1.5]) c.fillRect(middle + dx, base + 6, 1, 7);
  }

  /** Says which day a click would lead to. */
  #drawHover(c: CanvasRenderingContext2D, base: number, span: number, locale: Locale): void {
    const hover = this.#hover;
    if (!hover || this.#drag || hover.hit || (hover.zone !== 'events' && hover.zone !== 'scale'))
      return;
    if (Math.abs(this.#x(this.#atlas.clock.now) - hover.x) < 14) return;
    c.fillStyle = `rgba(${INK}, 0.3)`;
    c.fillRect(Math.round(hover.x), 8, 1, base - 8);
    c.font = `600 11.5px ${FONT}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const text = short(this.#time(hover.x), resolutionFor(span, 0), locale, this.#clock);
    const w = c.measureText(text).width + 14;
    const left = Math.max(4, Math.min(this.#width - w - 4, hover.x - w / 2));
    c.fillStyle = `rgb(${INK})`;
    c.beginPath();
    c.roundRect(left, base + 3, w, SCALE - 7, 3);
    c.fill();
    c.fillStyle = '#070b10';
    c.fillText(text, left + w / 2, base + 13);
  }

  #drawStrip(c: CanvasRenderingContext2D, window: TimeWindow, locale: Locale): void {
    const top = this.#height - STRIP + 3;
    const height = STRIP - 7;
    const left = this.#inset;
    const width = this.#width - 2 * left;
    const frame = this.#navigator();
    c.fillStyle = `rgba(${INK}, 0.07)`;
    c.fillRect(left, top, width, height);

    // How much is known about each time, in years and not in pixels, so that the lens changes nothing.
    const { sums, most } = this.#known(width);
    c.fillStyle = `rgba(${INK}, 0.36)`;
    let before = this.#sum(sums, frame.timeAt(0));
    for (let x = 0; x < width; x += 3) {
      const [a, b] = [frame.timeAt(x), frame.timeAt(x + 3)];
      const sum = this.#sum(sums, b);
      const rate = b > a ? (sum - before) / (b - a) : 0;
      before = sum;
      if (rate <= 0) continue;
      const h = Math.max(1, Math.min(1, (rate / most) ** 0.4) * (height - 9));
      c.fillRect(left + x, top + height - h, 2, h);
    }

    const taken = this.#drawDates(c, window, frame, top, locale);
    c.font = `450 10.5px ${FONT}`;
    c.textAlign = 'left';
    const { start, end } = this.#atlas.manifest.extent;
    let free = left;
    for (const { t, label, major } of ticks(start, end, width, 88, locale, this.#clock)) {
      if (!major || !label) continue;
      const x = Math.round(left + frame.xOf(t));
      const w = c.measureText(label).width + 5;
      const covered = x + w > taken[0] - 6 && x < taken[1] + 6;
      if (x < free || x + w > left + width || covered) continue;
      free = x + w + 8;
      c.fillStyle = `rgba(${INK}, 0.24)`;
      c.fillRect(x, top, 1, height);
      c.fillStyle = `rgba(${INK}, 0.55)`;
      c.fillText(label, x + 4, top + 7);
    }

    const [a, b] = [left + frame.x, left + frame.end];
    c.fillStyle = 'rgba(255, 90, 60, 0.18)';
    c.fillRect(a, top, b - a, height);
    const on = (zone: Zone) => {
      if (this.#drag?.type === 'stretch') return this.#drag.edge === zone;
      return this.#drag ? this.#drag.type === zone : this.#hover?.zone === zone;
    };
    c.fillStyle = on('frame') ? LIGHT : RED;
    c.fillRect(a, top, b - a, 2);
    c.fillRect(a, top + height - 2, b - a, 2);
    for (const [zone, x, corners] of [
      ['start', a - GRIP, [5, 0, 0, 5]],
      ['end', b, [0, 5, 5, 0]],
    ] as const) {
      c.fillStyle = on(zone) ? LIGHT : RED;
      c.beginPath();
      c.roundRect(x, top, GRIP, height, [...corners]);
      c.fill();
      const [middle, tip] = [x + GRIP / 2, zone === 'start' ? -2 : 2];
      c.strokeStyle = DARK;
      c.lineWidth = 1.6;
      c.beginPath();
      c.moveTo(middle - tip, top + height / 2 - 4.5);
      c.lineTo(middle + tip, top + height / 2);
      c.lineTo(middle - tip, top + height / 2 + 4.5);
      c.stroke();
    }
    c.fillStyle = '#fff';
    c.fillRect(left + frame.xOf(this.#atlas.clock.now) - 1, top + 2, 2, height - 4);
  }

  /** First and last date of the window next to its frame, or together where there is only one side. */
  #drawDates(
    c: CanvasRenderingContext2D,
    window: TimeWindow,
    frame: Navigator,
    top: number,
    locale: Locale,
  ): [from: number, to: number] {
    const [first, last] = edges(window, this.#atlas.manifest.extent, locale, this.#clock);
    c.font = `600 11.5px ${FONT}`;
    c.textBaseline = 'middle';
    const y = top + (STRIP - 7) / 2 + 0.5;
    const [a, b] = [this.#inset + frame.x - GRIP - 7, this.#inset + frame.end + GRIP + 7];
    const right = this.#width - this.#inset;
    const wide = (text: string) => c.measureText(text).width;
    const write = (text: string, x: number, align: 'left' | 'right') => {
      c.textAlign = align;
      c.lineWidth = 5;
      c.lineJoin = 'round';
      c.strokeStyle = 'rgba(12, 16, 21, 0.9)';
      c.strokeText(text, x, y);
      c.fillStyle = `rgb(${INK})`;
      c.fillText(text, x, y);
    };
    const both = first === last ? first : `${first} – ${last}`;
    const [fits, fitsToo] = [a - wide(first) > this.#inset, b + wide(last) < right];
    if (fits && fitsToo && first !== last) {
      write(first, a, 'right');
      write(last, b, 'left');
      return [a - wide(first), b + wide(last)];
    }
    if (a - wide(both) > this.#inset) {
      write(both, a, 'right');
      return [a - wide(both), b];
    }
    if (b + wide(both) < right) {
      write(both, b, 'left');
      return [a, b + wide(both)];
    }
    write(first, a + GRIP + 14, 'left');
    write(last, b - GRIP - 14, 'right');
    return [a, b];
  }

  /** Counts of all records up to a time, and the highest rate per day that the strip can show. */
  #known(width: number) {
    if (this.#density?.width === width) return this.#density;
    const { counts } = this.#atlas.manifest.density;
    const sums = [0];
    for (const n of counts) sums.push((sums.at(-1) ?? 0) + n);
    const { start, end } = this.#atlas.manifest.extent;
    const step = ((end - start) / width) * 3;
    let most = Number.MIN_VALUE;
    for (let t = start; t < end; t += step)
      most = Math.max(most, (this.#sum(sums, t + step) - this.#sum(sums, t)) / step);
    this.#density = { sums, most, width };
    return this.#density;
  }
  #sum(sums: number[], t: Instant): number {
    const { start, end } = this.#atlas.manifest.density;
    const i = Math.max(0, Math.min(1, (t - start) / (end - start))) * (sums.length - 1);
    const [a = 0, b = a] = [sums[Math.floor(i)], sums[Math.ceil(i)]];
    return a + (b - a) * (i % 1);
  }
}

const ordered = ({ start, end }: { start: Instant; end: Instant }) => ({
  start: Math.min(start, end),
  end: Math.max(start, end, Math.min(start, end) + 0.25),
});

function shorten(text: string, most: number): string {
  if (text.length <= most) return text;
  const cut = text.slice(0, most - 1);
  const space = cut.lastIndexOf(' ');
  return `${cut.slice(0, space > 8 ? space : most)} …`;
}
