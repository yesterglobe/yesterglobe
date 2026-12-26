import type { Lifeboat, SinkingFile } from '@atlas/format';
import { useMemo } from 'react';
import { clockOf, count, type Entry, entries } from '../engine/sea/log.ts';
import { useAtlas, useLocale, useValue } from './context.ts';
import { Icon } from './icons.tsx';

/** The sinking that is being watched, and the second in it. */
function useSinking(): { file: SinkingFile; t: number; part: number; go: Go } | null {
  const atlas = useAtlas();
  const ship = useValue(atlas.aboard);
  const watch = useValue(atlas.watch);
  if (ship?.type !== 'sinking' || !watch) return null;
  const go = (seconds: number) => atlas.clock.seek(ship.file.zero + (seconds + 0.5) / 86_400);
  return { file: ship.file, t: watch.t, part: watch.part, go };
}
type Go = (seconds: number) => void;

/** The clock on board, who has left and who has not, and a plan of the boats. */
export function Tally() {
  const atlas = useAtlas();
  const { t, tr, locale } = useLocale();
  const now = useSinking();
  if (!now) return null;
  const { file, go } = now;
  const phase = file.phases[now.part];
  const { aboard, away, empty } = count(file, now.t);
  const number = (n: number) => n.toLocaleString(locale);
  const gone = phase?.what === 'adrift' || phase?.what === 'rescue';
  const last = phase?.what === 'rescue';
  const { sinking } = t;
  const event = entries(file).findLast((entry) => entry.t <= now.t);
  const values: [name: string, value: string][] = [
    [tr(file.clock.name), clockOf(file, now.t, !gone)],
    ...((last
      ? [
          [sinking.saved, number(file.people.saved)],
          [sinking.died, number(file.people.died)],
        ]
      : [
          gone ? [sinking.away, number(away)] : [sinking.aboard, number(aboard)],
          away > 0 || gone
            ? [sinking.empty, number(empty)]
            : [sinking.seats, number(file.boats.reduce((sum, { seats }) => sum + seats, 0))],
        ]) as [string, string][]),
  ];
  return (
    <section className="flight sinking" aria-label={sinking.label}>
      <h2>{phase && tr(phase.name)}</h2>
      <dl>
        {values.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <Plan file={file} t={now.t} go={go} />
      {event && <p key={event.t}>{<Line entry={event} />}</p>}
      <button type="button" className="text" onClick={() => atlas.disembark()}>
        <Icon name="globe" size={18} />
        {t.flight.leave}
      </button>
    </section>
  );
}

const nameOf = (boat: Lifeboat) => boat.id.toUpperCase();

/** How full a boat was. Nobody sat down in the two that were washed off the deck. */
function useFilled(): (boat: Lifeboat) => string {
  const { t } = useLocale();
  return ({ washed, people, seats }) =>
    (washed ? t.sinking.washed : t.sinking.taken)
      .replace('{n}', String(people))
      .replace('{of}', String(seats));
}

/** A boat of the log with its numbers, or the sentence that is written there. */
function Line({ entry: { text, boat }, whole = true }: { entry: Entry; whole?: boolean }) {
  const { t, tr } = useLocale();
  const filled = useFilled();
  if (!boat) return tr(text);
  return (
    <>
      <b>
        {t.sinking.boat} {nameOf(boat)}
      </b>{' '}
      {filled(boat)}
      {whole && <small>{tr(text)}</small>}
    </>
  );
}

/** Both sides of the ship as seen from above. A boat fills up to where it was filled. */
function Plan({ file, t, go }: { file: SinkingFile; t: number; go: Go }) {
  const { t: words } = useLocale();
  const filled = useFilled();
  const sides = useMemo(
    () =>
      (['starboard', 'port'] as const).map((side) => ({
        side,
        boats: file.boats.filter((boat) => boat.side === side).sort((a, b) => a.at - b.at),
      })),
    [file],
  );
  return (
    <div className="plan">
      {sides.map(({ side, boats }) => (
        <ol key={side} aria-label={words.sinking[side]}>
          {boats.map((boat) => {
            const left = t >= boat.lowered;
            const share = Math.min(1, boat.people / boat.seats);
            const text = `${words.sinking.boat} ${nameOf(boat)}, ${clockOf(file, boat.lowered)}: ${filled(boat)}`;
            return (
              <li key={boat.id}>
                <button
                  type="button"
                  data-left={left}
                  data-washed={boat.washed}
                  style={{ '--share': left ? share : 0 } as React.CSSProperties}
                  title={text}
                  aria-label={text}
                  onClick={() => go(boat.lowered)}
                >
                  {nameOf(boat)}
                </button>
              </li>
            );
          })}
        </ol>
      ))}
    </div>
  );
}

/** Everything that has happened so far, the newest first and with all that is known. */
export function SinkingLog() {
  const { t } = useLocale();
  const now = useSinking();
  const file = now?.file;
  const all = useMemo(() => (file ? entries(file) : []), [file]);
  if (!now) return null;
  const past = all.filter((entry) => entry.t <= now.t);
  return (
    <section className="now" aria-label={t.sinking.log}>
      <h2>{t.sinking.log}</h2>
      <ul className="log sea">
        {past
          .slice(-9)
          .reverse()
          .map((entry, i) => (
            <li key={`${entry.t}-${entry.boat?.id ?? ''}`}>
              <button type="button" onClick={() => now.go(entry.t)}>
                <time>{clockOf(now.file, entry.t)}</time>
                <span>
                  <Line entry={entry} whole={i === 0} />
                </span>
              </button>
            </li>
          ))}
      </ul>
    </section>
  );
}
