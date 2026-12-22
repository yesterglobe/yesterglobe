import { parseSpan } from '@atlas/chronology';
import type { RecordDetail } from '@atlas/format';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { LayerName } from '../engine/atlas.ts';
import { api } from '../engine/data/api.ts';
import { useAtlas, useLocale } from './context.ts';
import { Icon } from './icons.tsx';

/** A guided story: each step moves the camera, then lets a stretch of time run. */
export function Story({ id, onExit }: { id: string; onExit: () => void }) {
  const atlas = useAtlas();
  const { t, tr } = useLocale();
  const [detail, setDetail] = useState<RecordDetail | null>(null);
  const [index, setIndex] = useState(0);
  const [running, setRunning] = useState(true);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const wants = useRef(running);
  wants.current = running;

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

  useEffect(() => {
    if (!step) return;
    const span = parseSpan(step.time);
    const start = span.start.earliest;
    const end = span.end?.latest ?? start + 1;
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
    timer.current = setTimeout(() => {
      atlas.clock.glide(start, end, step.seconds, () => {
        timer.current = setTimeout(() => {
          if (wants.current && !last) setIndex((i) => i + 1);
          else setRunning(false);
        }, 3200);
      });
    }, 1500);
    return () => clearTimeout(timer.current);
  }, [atlas, step, last]);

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
            style={{ '--seconds': `${step.seconds + 1.5}s` } as React.CSSProperties}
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
          onClick={() => {
            setRunning(!running);
            if (running) atlas.clock.pause();
            else if (!last) go(index + 1);
          }}
        >
          <Icon name={running ? 'pause' : 'play'} />
        </button>
        {last ? (
          <button type="button" className="solid" onClick={onExit}>
            {t.explore}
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
