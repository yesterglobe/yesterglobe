import { useCallback } from 'react';
import { missionTime, secondsOf } from '../engine/voyage/time.ts';
import { useAtlas, useLocale, useValue } from './context.ts';
import { Icon } from './icons.tsx';
import { distance, pace } from './measures.ts';

/** What the instruments show on board: how long, how high and how fast. */
export function Instruments() {
  const atlas = useAtlas();
  const { t, tr, locale } = useLocale();
  const ship = useValue(atlas.aboard);
  const flight = useValue(atlas.flight);
  if (ship?.type !== 'voyage' || !flight) return null;
  const { file } = ship;
  const { phases, log } = file.voyage;
  const part = phases[flight.part];
  const event = log.findLast((entry) => secondsOf(entry.t) <= flight.t);
  // Between the two bodies nobody is above anything.
  const between = part?.what === 'coast' && !flight.lunar && flight.height > 30_000;
  const values: [name: string, value: string][] = [
    [t.flight.time, missionTime(flight.t)],
    ...(between
      ? ([
          [t.flight.earth, distance(flight.earth, locale)],
          [t.flight.moon, distance(flight.moon, locale)],
        ] as [string, string][])
      : ([
          [
            flight.lunar ? t.flight.aboveMoon : t.flight.aboveEarth,
            distance(flight.height, locale),
          ],
        ] as [string, string][])),
    [t.flight.speed, pace(flight.speed, locale)],
  ];
  return (
    <section className="flight" aria-label={t.flight.label}>
      <h2>{part && tr(part.name)}</h2>
      <dl>
        {values.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {event && <p key={event.t}>{tr(event.text)}</p>}
      <button type="button" className="text" onClick={() => atlas.disembark()}>
        <Icon name="globe" size={18} />
        {t.flight.leave}
      </button>
    </section>
  );
}

/** Everything that has happened so far, the newest first. */
export function Log() {
  const atlas = useAtlas();
  const { t, tr } = useLocale();
  const ship = useValue(atlas.aboard);
  const flight = useValue(atlas.flight);
  const file = ship?.type === 'voyage' ? ship.file : null;
  const go = useCallback(
    (seconds: number) => {
      if (file) atlas.clock.seek(file.zero + seconds / 86_400);
    },
    [atlas, file],
  );
  if (!file || !flight) return null;
  const past = file.voyage.log.filter((entry) => secondsOf(entry.t) <= flight.t);
  return (
    <section className="now" aria-label={t.flight.log}>
      <h2>{t.flight.log}</h2>
      <ul className="log">
        {past
          .slice(-9)
          .reverse()
          .map((entry) => (
            <li key={entry.t}>
              <button type="button" onClick={() => go(secondsOf(entry.t))}>
                <time>{missionTime(secondsOf(entry.t))}</time>
                <span>{tr(entry.text)}</span>
              </button>
            </li>
          ))}
      </ul>
    </section>
  );
}
