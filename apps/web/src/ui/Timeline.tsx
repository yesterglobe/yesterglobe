import { useEffect, useRef, useState } from 'react';
import { useAtlas, useLocale, useValue } from './context.ts';
import { Icon } from './icons.tsx';
import { format, RATES, resolutionFor } from './time.ts';
import { TimelineView } from './timeline-view.ts';

export function Timeline() {
  const atlas = useAtlas();
  const { t, locale } = useLocale();
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<TimelineView | null>(null);
  const [selecting, setSelecting] = useState(false);
  const { playing, loop } = useValue(atlas.clock.state);
  const { start, end } = useValue(atlas.window);
  const now = useValue(atlas.time);

  useEffect(() => {
    if (!canvas.current) return;
    const created = new TimelineView(canvas.current, atlas);
    created.onSelected = () => setSelecting(false);
    view.current = created;
    return () => created.dispose();
  }, [atlas]);
  useEffect(() => {
    if (view.current) view.current.selecting = selecting;
  }, [selecting]);

  const { extent } = atlas.manifest;
  const zoomedIn = end - start < (extent.end - extent.start) * 0.9;
  const text = format(now, resolutionFor(end - start, 0), locale);
  return (
    <div className="timeline">
      <div className="transport">
        <button
          type="button"
          className="icon"
          onClick={() => atlas.step(-1)}
          title={t.previous}
          aria-label={t.previous}
        >
          <Icon name="previous" />
        </button>
        <button
          type="button"
          className="icon play"
          onClick={() => atlas.clock.toggle()}
          title={playing ? t.pause : t.play}
          aria-label={playing ? t.pause : t.play}
        >
          <Icon name={playing ? 'pause' : 'play'} size={26} />
        </button>
        <button
          type="button"
          className="icon"
          onClick={() => atlas.step(1)}
          title={t.next}
          aria-label={t.next}
        >
          <Icon name="next" />
        </button>
        <Speed />
        <button
          type="button"
          className="text"
          aria-pressed={loop !== null || selecting}
          onClick={() => {
            if (loop) atlas.clock.setLoop(null);
            else setSelecting(!selecting);
          }}
          title={loop ? t.clearLoop : t.loop}
          aria-label={loop ? t.clearLoop : t.loop}
        >
          <Icon name="loop" size={18} />
          <span className="wide">
            {selecting
              ? t.loopHint
              : loop
                ? `${format(loop.start, spanResolution(loop), locale)} – ${format(loop.end, spanResolution(loop), locale)}`
                : t.loop}
          </span>
        </button>
        {zoomedIn && (
          <button
            type="button"
            className="text whole"
            onClick={() => atlas.setWindow(extent)}
            title={t.wholeHistory}
          >
            <Icon name="expand" size={18} />
            <span className="wide">{t.wholeHistory}</span>
          </button>
        )}
      </div>
      <canvas
        ref={canvas}
        role="slider"
        tabIndex={0}
        aria-label={t.timeline}
        aria-valuemin={Math.round(extent.start)}
        aria-valuemax={Math.round(extent.end)}
        aria-valuenow={Math.round(now)}
        aria-valuetext={text}
      />
    </div>
  );
}

const spanResolution = ({ start, end }: { start: number; end: number }) =>
  resolutionFor((end - start) * 1.5 + 10, 0);

function Speed() {
  const atlas = useAtlas();
  const { t, locale } = useLocale();
  const automatic = useValue(atlas.autoRate);
  const { rate } = useValue(atlas.clock.state);
  const nearest = RATES.reduce((a, b) =>
    Math.abs(Math.log(b.days / rate)) < Math.abs(Math.log(a.days / rate)) ? b : a,
  );
  return (
    <label className="speed" title={t.speed}>
      <span className="hidden">{t.speed}</span>
      <select
        value={automatic ? 'auto' : String(nearest.days)}
        onChange={(event) => {
          const { value } = event.target;
          atlas.autoRate.set(value === 'auto');
          if (value !== 'auto') atlas.clock.setRate(Number(value));
        }}
      >
        <option value="auto">{t.automatic}</option>
        {RATES.map((r) => (
          <option key={r.days} value={r.days}>
            {r.label(locale)} / s
          </option>
        ))}
      </select>
    </label>
  );
}
