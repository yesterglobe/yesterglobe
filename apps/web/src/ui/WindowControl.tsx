import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { SHORTEST, spanOf } from '../engine/window.ts';
import { useAtlas, useLocale, useValue } from './context.ts';
import { Icon } from './icons.tsx';
import { edges, endOf, paged, parsePeriod, periodOf, spanLabel, UNITS, unitOf } from './periods.ts';
import { parseMoment, RATES } from './time.ts';

/** How much time the timeline shows: a button for less, one for more, and all the rest in a panel. */
export function WindowControl() {
  const atlas = useAtlas();
  const { t, locale } = useLocale();
  const window = useValue(atlas.window);
  const { loop } = useValue(atlas.clock.state);
  const { extent } = atlas.manifest;
  const span = spanOf(window);
  const all = span > spanOf(extent) * 0.97;
  const unit = all ? null : unitOf(window);
  const label = spanLabel(Math.min(span, spanOf(extent)), locale);
  return (
    <div className="window">
      <Zoom direction="out" idle={all} />
      <button
        type="button"
        className="text span"
        popoverTarget="window"
        title={t.windowHint}
        aria-label={`${t.window}: ${label}`}
      >
        {label}
        <Icon name="up" size={14} />
      </button>
      <Zoom direction="in" idle={span < SHORTEST * 1.01} />
      <div id="window" className="panel" popover="auto">
        <h2>{t.window}</h2>
        <div className="edges">
          <button
            type="button"
            className="icon"
            title={t.earlier}
            aria-label={t.earlier}
            onClick={() => atlas.leaf(paged(atlas.aim, -1))}
          >
            <Icon name="left" />
          </button>
          <EdgeField edge="start" />
          <EdgeField edge="end" />
          <button
            type="button"
            className="icon"
            title={t.later}
            aria-label={t.later}
            onClick={() => atlas.leaf(paged(atlas.aim, 1))}
          >
            <Icon name="right" />
          </button>
        </div>
        <div className="units">
          {UNITS.map((name) => (
            <button
              key={name}
              type="button"
              aria-pressed={unit === name}
              onClick={() => atlas.resizeWindow(periodOf(name, atlas.clock.now), true)}
            >
              {t.units[name]}
            </button>
          ))}
          <button type="button" aria-pressed={all} onClick={() => atlas.resizeWindow(extent, true)}>
            {t.wholeHistory}
          </button>
        </div>
        <div className="play-options">
          <button
            type="button"
            className="text"
            aria-pressed={loop !== null}
            onClick={() => atlas.repeat(loop ? null : atlas.aim)}
          >
            <Icon name="loop" size={18} />
            {t.loop}
          </button>
          <Speed />
        </div>
      </div>
    </div>
  );
}

/** A click is one step to the next round span. Held down, it goes on for as long as you like. */
function Zoom({ direction, idle }: { direction: 'in' | 'out'; idle: boolean }) {
  const atlas = useAtlas();
  const { t } = useLocale();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const stop = useRef<(() => void) | null>(null);
  const held = useRef(false);
  const release = () => {
    clearTimeout(timer.current);
    stop.current?.();
    stop.current = null;
  };
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      stop.current?.();
    },
    [],
  );
  const text = direction === 'in' ? t.zoomIn : t.zoomOut;
  return (
    <button
      type="button"
      className="icon"
      title={text}
      aria-label={text}
      aria-disabled={idle}
      onPointerDown={(event) => {
        held.current = false;
        if (event.button !== 0) return;
        const pace = direction === 'in' ? -2.2 : 2.2;
        timer.current = setTimeout(() => {
          held.current = true;
          stop.current = atlas.onFrame(({ dt }) => atlas.zoom(Math.exp(pace * dt)));
        }, 350);
      }}
      onPointerUp={release}
      onPointerLeave={release}
      onPointerCancel={release}
      onContextMenu={(event) => event.preventDefault()}
      onClick={() => {
        if (!held.current) atlas.zoomStep(direction);
        held.current = false;
      }}
    >
      <Icon name={direction === 'in' ? 'plus' : 'minus'} />
    </button>
  );
}

/** The first or the last date of the window, to read and to change. */
function EdgeField({ edge }: { edge: 'start' | 'end' }) {
  const atlas = useAtlas();
  const { t, locale } = useLocale();
  const window = useValue(atlas.window);
  const zone = useValue(atlas.zone);
  const [draft, setDraft] = useState<string | null>(null);
  const [wrong, setWrong] = useState(false);
  const [first, last] = edges(window, atlas.manifest.extent, locale, zone ?? undefined);

  const commit = () => {
    if (draft === null) return;
    const { extent } = atlas.manifest;
    const moment = parseMoment(draft);
    // Close to a scene people read the calendar of its time, so they write it too.
    const ahead = zone?.days ?? 0;
    // Whoever writes both dates into one field gets both.
    const next = moment
      ? { ...atlas.aim, [edge]: (edge === 'start' ? moment.t : endOf(moment)) - ahead }
      : parsePeriod(draft);
    if (!next || next.end <= next.start || next.start >= extent.end || next.end <= extent.start)
      return setWrong(true);
    atlas.resizeWindow(next, true);
    setDraft(null);
    setWrong(false);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Enter') commit();
    else if (event.key === 'Escape' && draft !== null) {
      event.preventDefault();
      setDraft(null);
      setWrong(false);
    }
  };
  return (
    <label>
      {edge === 'start' ? t.from : t.to}
      <input
        type="text"
        autoComplete="off"
        spellCheck={false}
        enterKeyHint="go"
        aria-invalid={wrong}
        value={draft ?? (edge === 'start' ? first : last)}
        onChange={(event) => setDraft(event.target.value)}
        onFocus={(event) => event.target.select()}
        onBlur={commit}
        onKeyDown={onKeyDown}
      />
    </label>
  );
}

export function Speed() {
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
