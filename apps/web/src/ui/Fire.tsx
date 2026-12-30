import type { Instant } from '@atlas/chronology';
import type { FireFile, SceneFile } from '@atlas/format';
import { useMemo } from 'react';
import { DAYS, dayOf, hoursOf, upTo } from '../engine/fire/hours.ts';
import { cluesOf } from '../engine/layers/scene.ts';
import { useAtlas, useLocale, useValue } from './context.ts';
import { Icon } from './icons.tsx';
import type { CoverRef } from './Outbreak.tsx';
import { format } from './time.ts';

/** Hours that a bar of the plot stands for, and its size in the drawing. */
const HOURS = 3;
const BAR = 6;
const HIGH = 74;

/** How far the fire has got, and what those who saw it say about single places. */
export function Fire({ file, fire, cover }: { file: SceneFile; fire: FireFile; cover: CoverRef }) {
  const atlas = useAtlas();
  const { t, tr } = useLocale();
  const { days, clear } = useValue(atlas.sceneView);
  const open = useValue(atlas.clue);
  return (
    <section className="now outbreak fire" aria-label={t.fire.label}>
      <div ref={cover} className="outbreak-body">
        <Progress file={file} fire={fire} />
        <div className="switches">
          <button type="button" aria-pressed={days} onClick={() => atlas.show({ days: !days })}>
            <Icon name="layers" size={18} />
            {t.fire.days}
          </button>
          <button type="button" aria-pressed={!clear} onClick={() => atlas.show({ clear: !clear })}>
            <Icon name="cloud" size={18} />
            {t.fire.smoke}
          </button>
        </div>
        <h2>{t.fire.places}</h2>
        <ul>
          {cluesOf(file).map((clue) => (
            <li key={clue.id} data-open={open === clue.id || undefined}>
              <button
                type="button"
                aria-expanded={open === clue.id}
                onClick={() => atlas.follow(open === clue.id ? null : clue.id)}
              >
                {tr(clue.name)}
                <small>{tr(clue.short)}</small>
              </button>
              {open === clue.id && <p>{tr(clue.text)}</p>}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** How many houses burn or have burned, and how many more with every three hours. */
function Progress({ file, fire }: { file: SceneFile; fire: FireFile }) {
  const atlas = useAtlas();
  const { t, locale } = useLocale();
  const now = useValue(atlas.time);
  const hours = useMemo(() => hoursOf(fire), [fire]);
  const churches = useMemo(
    () => fire.buildings.filter(({ what }) => what === 'church').map(({ minute }) => minute),
    [fire],
  );
  const bars = useMemo(() => {
    const first = dayOf(hours[0] ?? 0) * 24;
    const last = (dayOf(hours.at(-1) ?? 0) + 1) * 24;
    return Array.from({ length: (last - first) / HOURS }, (_, i) => {
      const from = first + i * HOURS;
      return { from, houses: upTo(hours, from + HOURS) - upTo(hours, from) };
    });
  }, [hours]);
  const [first] = bars;
  if (!first) return null;
  const hour = (now - file.start) * 24;
  const at = (h: number): Instant => file.start + h / 24;
  const most = Math.max(...bars.map(({ houses }) => houses));
  const width = bars.length * BAR;
  const span = bars.length * HOURS;
  const x = Math.max(0, Math.min(1, (hour - first.from) / span)) * width;
  const number = (n: number) => n.toLocaleString(locale === 'de' ? 'de-DE' : 'en-GB');
  const burnt = upTo(hours, hour);
  const gone = churches.filter((minute) => minute !== null && minute <= hour * 60).length;
  const zone = file.clock;
  const day = (h: number) =>
    format(at(h) + 0.5, 'day', locale, zone)
      .replace(/ \d{4}$/, '')
      .replace(/(\p{L}{3})\p{L}+/u, '$1');
  const days = bars.filter((_, i) => i % (24 / HOURS) === 0);
  return (
    <div className="days">
      <p>
        <strong>{number(burnt)}</strong>
        <span>{t.fire.houses(number(hours.length))}</span>
      </p>
      <p>
        <strong>{gone}</strong>
        <span>{t.fire.churches}</span>
      </p>
      <div className="plot">
        <svg viewBox={`0 0 ${width} ${HIGH + 1}`} preserveAspectRatio="none" aria-hidden="true">
          {bars.map(({ from, houses }, i) => {
            const high = (houses / most) * (HIGH - 4);
            return (
              <rect
                key={from}
                x={i * BAR + 0.5}
                width={BAR - 1}
                y={HIGH - high}
                height={high}
                rx={1}
                style={{ fill: DAYS[Math.min(DAYS.length - 1, dayOf(from) - dayOf(first.from))] }}
                opacity={from <= hour ? 1 : 0.35}
              />
            );
          })}
          <line x1={0} x2={width} y1={HIGH + 0.5} y2={HIGH + 0.5} />
          <line className="needle" x1={x} x2={x} y1={0} y2={HIGH} />
        </svg>
        <input
          type="range"
          min={0}
          max={span}
          step={0.5}
          value={Math.max(0, Math.min(span, hour - first.from))}
          aria-label={t.fire.time}
          aria-valuetext={`${format(now, 'minute', locale, zone)}: ${number(burnt)} ${t.fire.houses(number(hours.length))}`}
          onChange={(event) => {
            atlas.clock.pause();
            atlas.clock.seek(at(first.from + Number(event.target.value)));
          }}
        />
      </div>
      <div className="ends">
        {days.map(({ from }) => (
          <span key={from}>{day(from)}</span>
        ))}
      </div>
    </div>
  );
}
