import type { Instant } from '@atlas/chronology';
import type { EruptionFile, SceneFile } from '@atlas/format';
import { useMemo } from 'react';
import { columnAt, depthAt, depthsAt, endOf } from '../engine/eruption/hours.ts';
import { cluesOf } from '../engine/layers/scene.ts';
import { useAtlas, useLocale, useValue } from './context.ts';
import { Icon } from './icons.tsx';
import type { CoverRef } from './Outbreak.tsx';
import { format } from './time.ts';

/** Size of the drawing, and how many metres it shows from the street upwards. */
const WIDE = 232;
const HOUSE = 58;
const HIGH = 112;
const METRES = 8;
/** Minutes before the first stone and after the last ash. */
const BEFORE = 60;
const AFTER = 90;

/** How deep the town lies buried, and what single places tell about it. */
export function Eruption({
  file,
  eruption,
  cover,
}: {
  file: SceneFile;
  eruption: EruptionFile;
  cover: CoverRef;
}) {
  const atlas = useAtlas();
  const { t, tr } = useLocale();
  const { finds } = useValue(atlas.sceneView);
  const open = useValue(atlas.clue);
  return (
    <section className="now outbreak fire" aria-label={t.eruption.label}>
      <div ref={cover} className="outbreak-body">
        <Depth file={file} eruption={eruption} />
        <div className="switches">
          <button type="button" aria-pressed={finds} onClick={() => atlas.show({ finds: !finds })}>
            <Icon name="layers" size={18} />
            {t.eruption.finds}
          </button>
        </div>
        <h2>{t.eruption.places}</h2>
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

const across = (minute: number, first: number, last: number) =>
  ((Math.max(first, Math.min(last, minute)) - first) / (last - first)) * (WIDE - HOUSE);
const y = (metres: number) => HIGH - (metres / METRES) * HIGH;

/** One area for each layer: how high it reached at which hour. */
function drawn({ layers }: EruptionFile) {
  const first = Math.min(...layers.map(({ from }) => from)) - BEFORE;
  const last = endOf({ layers }) + AFTER;
  const times = [...new Set([first, ...layers.flatMap(({ from, to }) => [from, to]), last])].sort(
    (a, b) => a - b,
  );
  const heights = times.map((minute) => depthsAt({ layers }, minute));
  const line = (k: number) =>
    times.map((minute, i) => {
      const below = (heights[i] ?? []).slice(0, k).reduce((sum, d) => sum + d, 0);
      return `${across(minute, first, last)},${y(below)}`;
    });
  const areas = layers.map(({ what, name }, k) => ({
    what,
    key: name.en,
    points: [...line(k + 1), ...line(k).reverse()].join(' '),
  }));
  return { first, last, areas };
}

/** The layers as they grow with the hours, next to a house of the same scale. */
function Depth({ file, eruption }: { file: SceneFile; eruption: EruptionFile }) {
  const atlas = useAtlas();
  const { t, locale } = useLocale();
  const now = useValue(atlas.time);
  const { first, last, areas } = useMemo(() => drawn(eruption), [eruption]);
  const x = (minute: number) => across(minute, first, last);
  const minute = (now - file.start) * 1440;
  const at = (m: number): Instant => file.start + m / 1440;
  const begins = eruption.column[0]?.minute ?? 0;
  const depth = depthAt(eruption, minute);
  const metres = (n: number) =>
    n.toLocaleString(locale === 'de' ? 'de-DE' : 'en-GB', {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    });
  const zone = file.clock;
  const km = Math.round(columnAt(eruption, minute));
  // Round hours of the place, as many as there is room for.
  const step = last - first > 1440 ? 720 : 360;
  const ahead = zone?.minutes ?? 60;
  const day = (((at(first) * 1440 + ahead) % step) + step) % step;
  const hours: number[] = [];
  for (let m = first + ((step - day) % step); m <= last; m += step) hours.push(Math.round(m));
  const wall = WIDE - HOUSE + 8;
  return (
    <div className="days">
      <p>
        <strong>{metres(depth)} m</strong>
        <span>{t.eruption.depth}</span>
      </p>
      <p>
        <strong>{km > 0 ? `${km} km` : '–'}</strong>
        <span>
          {km > 0 ? t.eruption.column : minute < begins ? t.eruption.calm : t.eruption.fallen}
        </span>
      </p>
      <div className="plot cut">
        <svg viewBox={`0 0 ${WIDE} ${HIGH + 1}`} aria-hidden="true">
          <path
            className="house"
            d={`M${wall} ${y(0)}V${y(6)}L${wall - 4} ${y(6)}L${wall + 21} ${y(7.4)}L${wall + 46} ${y(6)}H${wall + 42}V${y(0)}`}
          />
          <rect className="door" x={wall + 7} width={11} y={y(2.6)} height={y(0) - y(2.6)} />
          <rect className="door" x={wall + 27} width={8} y={y(5)} height={y(3.9) - y(5)} />
          {areas.map(({ what, key, points }) => (
            <polygon key={key} className={what} points={points} />
          ))}
          <rect
            className="now-deep"
            x={wall - 8}
            width={HOUSE}
            y={y(depth)}
            height={y(0) - y(depth)}
          />
          <line x1={0} x2={WIDE} y1={HIGH + 0.5} y2={HIGH + 0.5} />
          <line className="needle" x1={x(minute)} x2={x(minute)} y1={0} y2={HIGH} />
        </svg>
        <input
          type="range"
          min={first}
          max={last}
          step={5}
          value={Math.max(first, Math.min(last, minute))}
          aria-label={t.eruption.time}
          aria-valuetext={`${format(now, 'minute', locale, zone)}: ${metres(depth)} m`}
          onChange={(event) => {
            atlas.clock.pause();
            atlas.clock.seek(at(Number(event.target.value)));
          }}
        />
      </div>
      <div className="ends cut">
        {hours.map((m) => (
          <span
            key={m}
            data-first={m - first < 60 || undefined}
            style={{ left: `${(x(m) / (WIDE - HOUSE)) * 100}%` }}
          >
            {clock(at(m), ahead)}
          </span>
        ))}
      </div>
    </div>
  );
}

/** "13:00", in the time of the place. */
function clock(t: Instant, ahead: number): string {
  const minutes = Math.round((((t % 1) + 1) % 1) * 1440 + ahead + 1440) % 1440;
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(Math.floor(minutes / 60))}:${two(Math.round(minutes % 60))}`;
}
