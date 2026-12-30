import { useEffect, useRef } from 'react';
import { useAtlas, useLocale, useValue } from './context.ts';
import { Icon } from './icons.tsx';
import { format, resolutionFor } from './time.ts';
import { TimelineView } from './timeline-view.ts';
import { Speed, WindowControl } from './WindowControl.tsx';

export function Timeline() {
  const atlas = useAtlas();
  const { t, locale } = useLocale();
  const canvas = useRef<HTMLCanvasElement>(null);
  const { playing, loop } = useValue(atlas.clock.state);
  const { start, end } = useValue(atlas.window);
  const now = useValue(atlas.time);

  useEffect(() => {
    if (!canvas.current) return;
    const view = new TimelineView(canvas.current, atlas);
    return () => view.dispose();
  }, [atlas]);

  const { extent } = atlas.manifest;
  const zone = useValue(atlas.zone);
  const text = format(now, resolutionFor(end - start, 0), locale, zone ?? undefined);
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
          className="icon repeat"
          aria-pressed={loop !== null}
          onClick={() => atlas.repeat(loop ? null : atlas.aim)}
          title={t.loop}
          aria-label={t.loop}
        >
          <Icon name="loop" />
        </button>
        <WindowControl />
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
