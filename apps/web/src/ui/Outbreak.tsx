import { type Instant, parseDate } from '@atlas/chronology';
import type { SceneFile } from '@atlas/format';
import { useMemo } from 'react';
import { useAtlas, useLocale, useValue } from './context.ts';
import { Icon } from './icons.tsx';
import { format } from './time.ts';

const DAY = 6;
const HIGH = 74;

/** What is known about the outbreak on this day, and the traces that led to its cause. */
export function Outbreak({ file, cover }: { file: SceneFile; cover: CoverRef }) {
  const atlas = useAtlas();
  const { t, tr } = useLocale();
  const { ways, section } = useValue(atlas.sceneView);
  const open = useValue(atlas.clue);
  const outbreak = file.scene.outbreak;
  if (!outbreak) return null;
  return (
    <section className="now outbreak" aria-label={t.outbreak.label}>
      <div ref={cover} className="outbreak-body">
        <Days file={file} />
        <div className="switches">
          <button type="button" aria-pressed={ways} onClick={() => atlas.show({ ways: !ways })}>
            <Icon name="water" size={18} />
            {t.outbreak.ways}
          </button>
          {ways && outbreak.border?.note && <p>{tr(outbreak.border.note)}</p>}
          {outbreak.section && (
            <button
              type="button"
              aria-pressed={section}
              onClick={() => atlas.show({ section: !section })}
            >
              <Icon name="cut" size={18} />
              {t.outbreak.section}
            </button>
          )}
        </div>
        <h2>{t.outbreak.clues}</h2>
        <ul>
          {outbreak.clues.map((clue) => (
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
export type CoverRef = (element: HTMLElement | null) => (() => void) | undefined;

/** How many fell ill and how many died on each day. The day can be chosen by hand. */
function Days({ file }: { file: SceneFile }) {
  const atlas = useAtlas();
  const { t, locale } = useLocale();
  const now = useValue(atlas.time);
  const days = useMemo(
    () => (file.outbreak?.days ?? []).filter((day) => day.t >= file.start),
    [file],
  );
  const closed = file.scene.outbreak?.wells.find((well) => well.closed)?.closed;
  const [first] = days;
  const last = days.at(-1);
  if (!first || !last) return null;
  const day = days.find((d) => now >= d.t && now < d.t + 1);
  const most = Math.max(...days.map((d) => Math.max(d.seized, d.died)));
  const x = (at: Instant) => (at - first.t) * DAY;
  const y = (people: number) => HIGH - (people / most) * (HIGH - 4);
  const width = days.length * DAY;
  const shut = closed && parseDate(closed.t).earliest;
  const name = (at: Instant) => format(at, 'day', locale).replace(/,? \d{4}$/, '');
  return (
    <div className="days">
      <p>
        <strong>{day?.seized ?? 0}</strong>
        <span data-key="seized">{t.outbreak.seized}</span>
      </p>
      <p>
        <strong>{day?.died ?? 0}</strong>
        <span data-key="died">{t.outbreak.died}</span>
      </p>
      <div className="plot">
        <svg viewBox={`0 0 ${width} ${HIGH + 1}`} preserveAspectRatio="none" aria-hidden="true">
          {days.map((d) => (
            <rect
              key={d.t}
              x={x(d.t) + 1}
              width={DAY - 2}
              y={y(d.seized)}
              height={HIGH - y(d.seized)}
              rx={1.5}
              data-now={d === day}
            />
          ))}
          <polyline
            points={days.map((d) => `${x(d.t) + DAY / 2},${y(d.died).toFixed(1)}`).join(' ')}
            vectorEffect="non-scaling-stroke"
          />
          <line x1={0} x2={width} y1={HIGH + 0.5} y2={HIGH + 0.5} />
          {shut && <line className="shut" x1={x(shut)} x2={x(shut)} y1={8} y2={HIGH} />}
        </svg>
        {shut && (
          <span className="shut" style={{ left: `${(x(shut) / width) * 100}%` }}>
            {t.outbreak.shut}
          </span>
        )}
        <input
          type="range"
          min={0}
          max={days.length - 1}
          value={Math.max(0, Math.min(days.length - 1, Math.floor(now - first.t)))}
          aria-label={t.outbreak.day}
          aria-valuetext={
            day &&
            `${name(day.t)}: ${day.seized} ${t.outbreak.seized}, ${day.died} ${t.outbreak.died}`
          }
          onChange={(event) => {
            atlas.clock.pause();
            atlas.clock.seek(first.t + Number(event.target.value) + 0.999);
          }}
        />
      </div>
      <div className="ends">
        <span>{name(first.t)}</span>
        <span>{name(last.t)}</span>
      </div>
    </div>
  );
}
