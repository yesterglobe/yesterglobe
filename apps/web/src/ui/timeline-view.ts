import type { Instant, Locale } from '@atlas/chronology';
import type { RecordSummary } from '@atlas/format';
import type { Atlas, TimeWindow } from '../engine/atlas.ts';
import { ticks } from './time.ts';

const OVERVIEW = 16;
const SCALE = 24;
const FONT = '"Archivo Variable", sans-serif';
const INK = '241, 237, 227';
const RED = '#ff5a3c';

type Drag =
  | { type: 'scrub'; resume: boolean; moved: boolean; x: number; hit: RecordSummary | null }
  | { type: 'overview'; grab: number }
  | { type: 'edge'; edge: 'start' | 'end' }
  | { type: 'select'; from: Instant }
  | { type: 'pinch'; distance: number; window: TimeWindow; center: number };

/**
 * The time axis: a detailed part to work in, and below it all of history as a thin
 * strip that shows where you are. Drawn by hand on a canvas because it changes with
 * every frame while time runs.
 */
export class TimelineView {
  selecting = false;
  onSelected: () => void = () => {};
  #canvas: HTMLCanvasElement;
  #atlas: Atlas;
  #width = 0;
  #height = 0;
  #drag: Drag | null = null;
  #pointers = new Map<number, number>();
  #hover: { x: number; hit: RecordSummary | null } | null = null;
  #labels: { x: number; y: number; w: number; record: RecordSummary }[] = [];
  #drawn = '';
  #cleanup: (() => void)[] = [];
  #relief: { width: number; path: Path2D; density: Path2D } | null = null;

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
    on('wheel', this.#wheel);
    this.#cleanup.push(
      () => observer.disconnect(),
      atlas.onFrame(() => this.#draw()),
    );
    this.#resize();
  }

  dispose(): void {
    for (const f of this.#cleanup) f();
  }

  zoom(factor: number, around = this.#atlas.clock.now): void {
    const { start, end } = this.#atlas.window.get();
    this.#atlas.setWindow({
      start: around - (around - start) * factor,
      end: around + (end - around) * factor,
    });
  }

  #resize(): void {
    const ratio = Math.min(2, devicePixelRatio);
    const { width, height } = this.#canvas.getBoundingClientRect();
    this.#width = width;
    this.#height = height;
    this.#canvas.width = Math.round(width * ratio);
    this.#canvas.height = Math.round(height * ratio);
    this.#drawn = '';
  }

  // Coordinates --------------------------------------------------------------

  #x(t: Instant): number {
    const { start, end } = this.#atlas.window.get();
    return ((t - start) / (end - start)) * this.#width;
  }
  #time(x: number): Instant {
    const { start, end } = this.#atlas.window.get();
    return start + (x / this.#width) * (end - start);
  }
  #overviewX(t: Instant): number {
    const { start, end } = this.#atlas.manifest.extent;
    return Math.max(0, Math.min(1, (t - start) / (end - start))) * this.#width;
  }
  #overviewTime(x: number): Instant {
    const { start, end } = this.#atlas.manifest.extent;
    return start + Math.max(0, Math.min(1, x / this.#width)) * (end - start);
  }

  // Input ---------------------------------------------------------------------

  #local(e: PointerEvent | WheelEvent): [number, number] {
    const box = this.#canvas.getBoundingClientRect();
    return [e.clientX - box.left, e.clientY - box.top];
  }

  #down = (e: PointerEvent): void => {
    if (e.button !== 0) return;
    this.#canvas.setPointerCapture(e.pointerId);
    const [x, y] = this.#local(e);
    this.#pointers.set(e.pointerId, x);
    if (this.#pointers.size === 2) {
      const [a = 0, b = 0] = this.#pointers.values();
      this.#drag = {
        type: 'pinch',
        distance: Math.max(20, Math.abs(a - b)),
        window: this.#atlas.window.get(),
        center: (a + b) / 2,
      };
      return;
    }
    const { clock } = this.#atlas;
    if (y > this.#height - OVERVIEW) {
      const { start, end } = this.#atlas.window.get();
      const t = this.#overviewTime(x);
      const inside = t > start && t < end;
      this.#drag = { type: 'overview', grab: inside ? t - (start + end) / 2 : 0 };
      if (!inside) this.#moveOverview(x);
      return;
    }
    const loop = clock.state.get().loop;
    if (loop && !this.selecting) {
      for (const edge of ['start', 'end'] as const) {
        if (Math.abs(this.#x(loop[edge]) - x) < 9) {
          this.#drag = { type: 'edge', edge };
          return;
        }
      }
    }
    if (this.selecting || e.shiftKey) {
      this.#drag = { type: 'select', from: this.#time(x) };
      return;
    }
    const resume = clock.state.get().playing;
    this.#drag = { type: 'scrub', resume, moved: false, x, hit: this.#hit(x, y) };
    if (!this.#drag.hit) {
      clock.pause();
      clock.seek(this.#time(x));
    }
  };

  #move = (e: PointerEvent): void => {
    const [x, y] = this.#local(e);
    const drag = this.#drag;
    if (this.#pointers.has(e.pointerId)) this.#pointers.set(e.pointerId, x);
    if (!drag) {
      this.#hover = y > this.#height - OVERVIEW ? null : { x, hit: this.#hit(x, y) };
      this.#canvas.style.cursor = this.#hover?.hit
        ? 'pointer'
        : this.selecting
          ? 'crosshair'
          : 'default';
      return;
    }
    const { clock } = this.#atlas;
    if (drag.type === 'pinch') {
      const [a = 0, b = 0] = this.#pointers.values();
      const { start, end } = drag.window;
      const span = ((end - start) * drag.distance) / Math.max(20, Math.abs(a - b));
      const t = start + (drag.center / this.#width) * (end - start);
      const from = t - ((a + b) / 2 / this.#width) * span;
      this.#atlas.setWindow({ start: from, end: from + span });
    } else if (drag.type === 'overview') this.#moveOverview(x, drag.grab);
    else if (drag.type === 'edge') {
      const loop = clock.state.get().loop;
      if (loop) clock.setLoop(ordered({ ...loop, [drag.edge]: this.#time(x) }));
    } else if (drag.type === 'select') {
      if (Math.abs(this.#x(drag.from) - x) > 4)
        clock.setLoop(ordered({ start: drag.from, end: this.#time(x) }));
    } else {
      if (Math.abs(x - drag.x) > 3) drag.moved = true;
      if (!drag.moved) return;
      drag.hit = null;
      clock.pause();
      clock.seek(this.#time(x));
      // Close to the border the axis moves on, so that one drag can reach anything.
      const { start, end } = this.#atlas.window.get();
      const push = x < 40 ? x - 40 : x > this.#width - 40 ? x - this.#width + 40 : 0;
      if (push)
        this.#atlas.setWindow({
          start: start + (push / 1600) * (end - start),
          end: end + (push / 1600) * (end - start),
        });
    }
  };

  #up = (e: PointerEvent): void => {
    this.#pointers.delete(e.pointerId);
    const drag = this.#drag;
    this.#drag = null;
    if (drag?.type === 'scrub') {
      if (drag.hit && !drag.moved) void this.#atlas.visit(drag.hit.id);
      else if (drag.resume) this.#atlas.clock.play();
    } else if (drag?.type === 'select') {
      this.selecting = false;
      const { loop } = this.#atlas.clock.state.get();
      if (loop) this.#atlas.clock.seek(loop.start);
      this.onSelected();
    }
  };

  #moveOverview(x: number, grab = 0): void {
    const { start, end } = this.#atlas.window.get();
    const center = this.#overviewTime(x) - grab;
    this.#atlas.setWindow({ start: center - (end - start) / 2, end: center + (end - start) / 2 });
    const { clock } = this.#atlas;
    const window = this.#atlas.window.get();
    if (!clock.moving && (clock.now < window.start || clock.now > window.end)) {
      clock.seek((window.start + window.end) / 2);
    }
  }

  #wheel = (e: WheelEvent): void => {
    e.preventDefault();
    const [x] = this.#local(e);
    const { start, end } = this.#atlas.window.get();
    const pan = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : 0;
    if (pan) {
      const shift = (pan / this.#width) * (end - start);
      this.#atlas.setWindow({ start: start + shift, end: end + shift });
    } else {
      const lines = e.deltaMode === 1 ? 24 : 1;
      this.zoom(Math.exp(Math.max(-120, Math.min(120, e.deltaY * lines)) * 0.0022), this.#time(x));
    }
  };

  #hit(x: number, y: number): RecordSummary | null {
    const label = this.#labels.find(
      (l) => x >= l.x - 6 && x <= l.x + l.w + 6 && Math.abs(y - l.y) < 11,
    );
    return label?.record ?? null;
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
      loop?.start,
      loop?.end,
      this.#hover?.x,
      this.#hover?.hit?.id,
      this.selecting,
    ].join();
    if (key === this.#drawn || this.#width === 0) return;
    this.#drawn = key;
    const c = this.#canvas.getContext('2d') as CanvasRenderingContext2D;
    const ratio = this.#canvas.width / this.#width;
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    c.clearRect(0, 0, this.#width, this.#height);
    const base = this.#height - OVERVIEW - SCALE;
    this.#drawLoop(c, base);
    this.#drawEvents(c, base, window);
    this.#drawScale(c, base, window, locale.get());
    this.#drawOverview(c, window);
    this.#drawNeedle(c, base);
  }

  #drawScale(
    c: CanvasRenderingContext2D,
    base: number,
    { start, end }: TimeWindow,
    locale: Locale,
  ): void {
    c.fillStyle = `rgba(${INK}, 0.3)`;
    c.fillRect(0, base, this.#width, 1);
    c.font = `450 11.5px ${FONT}`;
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    for (const { t, label, major } of ticks(start, end, this.#width, 96, locale)) {
      const x = Math.round(this.#x(t));
      c.fillStyle = `rgba(${INK}, ${major ? 0.5 : 0.2})`;
      c.fillRect(x, base, 1, major ? 7 : 4);
      if (!label) continue;
      c.fillStyle = `rgba(${INK}, 0.66)`;
      c.fillText(label, x + 5, base + 12);
    }
  }

  #drawEvents(c: CanvasRenderingContext2D, base: number, { start, end }: TimeWindow): void {
    const { marks, index, selection } = this.#atlas;
    const visible: RecordSummary[] = [];
    for (const r of index.records.values()) {
      if (r.start <= end && r.end >= start && marks.styleOf(r.kind).mark !== 'none')
        visible.push(r);
    }
    visible.sort((a, b) => b.salience - a.salience || a.start - b.start);

    // Long events are bars, so that a war can be seen as a stretch of time.
    const lanes: number[] = [];
    const bars = visible
      .filter((r) => this.#x(r.end) - this.#x(r.start) > 14)
      .sort((a, b) => a.start - b.start);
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
    if (this.#hover && !this.#drag && !this.#hover.hit) {
      c.fillStyle = `rgba(${INK}, 0.3)`;
      c.fillRect(Math.round(this.#hover.x), 8, 1, base - 8);
    }
    const fade = c.createLinearGradient(0, 0, 0, base);
    fade.addColorStop(0, 'rgba(255, 90, 60, 0)');
    fade.addColorStop(0.35, RED);
    c.fillStyle = fade;
    c.fillRect(x - 0.75, 0, 1.5, base);
    c.fillStyle = RED;
    c.beginPath();
    c.moveTo(x - 6, base + 8);
    c.lineTo(x, base - 1);
    c.lineTo(x + 6, base + 8);
    c.closePath();
    c.fill();
  }

  #drawOverview(c: CanvasRenderingContext2D, { start, end }: TimeWindow): void {
    const top = this.#height - OVERVIEW + 3;
    const height = OVERVIEW - 4;
    if (this.#relief?.width !== this.#width) this.#relief = this.#shapeOverview(top, height);
    c.fillStyle = `rgba(${INK}, 0.07)`;
    c.fill(this.#relief.path);
    c.fillStyle = `rgba(${INK}, 0.4)`;
    c.fill(this.#relief.density);
    const [a, b] = [this.#overviewX(start), this.#overviewX(end)];
    const w = Math.max(6, b - a);
    c.fillStyle = 'rgba(255, 90, 60, 0.2)';
    c.fillRect((a + b - w) / 2, top, w, height);
    c.fillStyle = RED;
    c.fillRect((a + b - w) / 2, top, 1.5, height);
    c.fillRect((a + b + w) / 2 - 1.5, top, 1.5, height);
    const now = this.#overviewX(this.#atlas.clock.now);
    c.fillStyle = '#fff';
    c.fillRect(now - 0.75, top, 1.5, height);
  }

  #shapeOverview(top: number, height: number) {
    const path = new Path2D();
    path.rect(0, top, this.#width, height);
    const density = new Path2D();
    const { start, end, counts } = this.#atlas.manifest.density;
    const columns = Math.floor(this.#width / 3);
    const sums = new Array<number>(columns).fill(0);
    counts.forEach((n, i) => {
      const t = start + ((i + 0.5) / counts.length) * (end - start);
      const k = Math.min(columns - 1, Math.floor((this.#overviewX(t) / this.#width) * columns));
      sums[k] = (sums[k] ?? 0) + n;
    });
    const most = Math.max(...sums, 1);
    sums.forEach((n, i) => {
      if (n === 0) return;
      const h = Math.max(1, Math.sqrt(n / most) * height);
      density.rect(i * 3, top + height - h, 2, h);
    });
    return { width: this.#width, path, density };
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
