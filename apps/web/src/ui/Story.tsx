import { type Instant, type Locale, parseSpan } from '@atlas/chronology';
import type { ComponentData, RecordDetail, RecordSummary } from '@atlas/format';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { LayerName } from '../engine/atlas.ts';
import { api } from '../engine/data/api.ts';
import { useAtlas, useLocale } from './context.ts';
import { Icon } from './icons.tsx';

type Step = NonNullable<ComponentData['story']>['steps'][number];

/** Seconds before time starts to run, while the camera is on its way. */
const ARRIVE = 1.5;
/** Words that people read in a second, on the slow side. */
const READING = 2.9;

function bounds(step: Step): { start: Instant; end: Instant } {
  const span = parseSpan(step.time);
  const start = span.start.earliest;
  return { start, end: span.end?.latest ?? start + 1 };
}

/** How long a page stays after its stretch of time has passed: long enough to finish reading. */
function rest(step: Step, locale: Locale): number {
  const words = (step.text[locale] ?? step.text.en ?? '').split(/\s+/).length;
  return Math.max(3, words / READING - step.seconds - ARRIVE);
}

/** A guided story: each step moves the camera, then lets a stretch of time run. */
export function Story({
  id,
  next,
  onOpen,
  onExit,
}: {
  id: string;
  next: RecordSummary | undefined;
  onOpen: (id: string) => void;
  onExit: () => void;
}) {
  const atlas = useAtlas();
  const { t, tr, locale } = useLocale();
  const [detail, setDetail] = useState<RecordDetail | null>(null);
  const [index, setIndex] = useState(0);
  const [running, setRunning] = useState(true);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    api.record(id).then(setDetail, onExit);
  }, [id, onExit]);

  const steps = detail?.record.components.story?.steps ?? [];
  const step = steps[index];
  const last = index >= steps.length - 1;

  const go = useCallback((i: number) => {
    clearTimeout(timer.current);
    setIndex(Math.max(0, i));
  }, []);

  const turn = useCallback(() => {
    if (last) setRunning(false);
    else setIndex((i) => i + 1);
  }, [last]);

  /** Lets time run from here to the end of the step, waits for the reader, then turns the page. */
  const run = useCallback(
    (from: Instant) => {
      if (!step) return;
      const { start, end } = bounds(step);
      const seconds = (step.seconds * (end - from)) / (end - start);
      atlas.clock.glide(from, end, seconds, () => {
        timer.current = setTimeout(turn, rest(step, locale) * 1000);
      });
    },
    [atlas, step, turn, locale],
  );

  useEffect(() => {
    if (!step) return;
    const { start, end } = bounds(step);
    atlas.select(null);
    atlas.marks.highlight = step.focus ?? null;
    if (step.layers) {
      for (const name of Object.keys(atlas.layers.get()) as LayerName[])
        atlas.setLayer(name, step.layers.includes(name));
    }
    atlas.clock.pause();
    atlas.focusTime((start + end) / 2, Math.max(12, (end - start) * 1.7));
    atlas.clock.seek(start);
    atlas.fly(
      {
        center: step.view.center,
        zoom: atlas.fitZoom(step.view.zoom),
        pitch: step.view.pitch ?? 0,
        bearing: step.view.bearing ?? 0,
      },
      3.2,
    );
    setRunning(true);
  }, [atlas, step]);

  useEffect(() => {
    if (!running || !step) return;
    const { start, end } = bounds(step);
    const now = atlas.clock.now;
    // The camera gets a head start when the step begins, but not when it resumes.
    if (now >= end - 1e-6) timer.current = setTimeout(turn, 600);
    else if (now > start + 1e-6) run(now);
    else timer.current = setTimeout(() => run(start), ARRIVE * 1000);
    return () => {
      clearTimeout(timer.current);
      atlas.clock.pause();
    };
  }, [atlas, step, running, run, turn]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'ArrowRight' && !last) go(index + 1);
      else if (event.key === 'ArrowLeft') go(index - 1);
      else if (event.key === 'Escape') onExit();
      else return;
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [go, index, last, onExit]);

  if (!detail || !step) return null;
  return (
    <article className="story" aria-live="polite">
      <div className="progress">
        {steps.map((s, i) => (
          <button
            key={tr(s.heading)}
            type="button"
            aria-label={`${t.chapter} ${i + 1}: ${tr(s.heading)}`}
            aria-current={i === index ? 'step' : undefined}
            data-state={i < index ? 'done' : i === index ? 'now' : 'next'}
            style={
              {
                '--seconds': `${ARRIVE + step.seconds + rest(step, locale)}s`,
                '--run': running ? 'running' : 'paused',
              } as React.CSSProperties
            }
            onClick={() => go(i)}
          />
        ))}
      </div>
      <p className="over">{tr(detail.record.title)}</p>
      <div key={index} className="page">
        <h2>{tr(step.heading)}</h2>
        {tr(step.text)
          .split(/\n\s*\n/)
          .map((p) => (
            <p key={p.slice(0, 40)}>{p}</p>
          ))}
      </div>
      <div className="actions">
        <button
          type="button"
          className="icon"
          onClick={() => go(index - 1)}
          disabled={index === 0}
          aria-label={t.back}
          title={t.back}
        >
          <Icon name="left" />
        </button>
        <button
          type="button"
          className="icon"
          aria-label={running ? t.pause : t.play}
          title={running ? t.pause : t.play}
          onClick={() => setRunning(!running)}
        >
          <Icon name={running ? 'pause' : 'play'} />
        </button>
        {last ? (
          <button
            type="button"
            className="solid"
            title={next && tr(next.title)}
            onClick={() => (next ? onOpen(next.id) : onExit())}
          >
            {next ? t.nextStory : t.explore}
          </button>
        ) : (
          <button
            type="button"
            className="icon"
            onClick={() => go(index + 1)}
            aria-label={t.forward}
            title={t.forward}
          >
            <Icon name="right" />
          </button>
        )}
        <span className="count">
          {index + 1} / {steps.length}
        </span>
        <button type="button" className="text exit" onClick={onExit}>
          {t.exitStory}
        </button>
      </div>
    </article>
  );
}
