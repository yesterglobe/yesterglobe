import { useCallback } from 'react';
import { gateClock } from '../engine/labels.ts';
import { useAtlas, useLocale, useValue } from './context.ts';
import { Eruption } from './Eruption.tsx';
import { Fire } from './Fire.tsx';
import { Icon } from './icons.tsx';
import { Outbreak } from './Outbreak.tsx';
import { when } from './time.ts';

/** What is going on right now, for everyone who does not want to search the map for it. */
export function Now() {
  const atlas = useAtlas();
  const { t, tr, locale } = useLocale();
  const happenings = useValue(atlas.happenings);
  const selection = useValue(atlas.selection);
  const staged = useValue(atlas.staged);
  const gates = useValue(atlas.gates);
  const quarter = useValue(atlas.quarter);
  const { start, end } = useValue(atlas.window);
  // The names on the map keep clear of this list, wherever it ends.
  const cover = useCallback(
    (list: HTMLElement | null) => {
      if (!list) return;
      const measure = () => {
        const { width, left, top, right, bottom } = list.getBoundingClientRect();
        atlas.setCover(width > 0 ? { left, top, right, bottom } : null);
      };
      const observer = new ResizeObserver(measure);
      observer.observe(list);
      return () => {
        observer.disconnect();
        atlas.setCover(null);
      };
    },
    [atlas],
  );
  if (quarter?.eruption)
    return <Eruption file={quarter} eruption={quarter.eruption} cover={cover} />;
  if (quarter?.fire) return <Fire file={quarter} fire={quarter.fire} cover={cover} />;
  if (quarter) return <Outbreak file={quarter} cover={cover} />;
  if (staged && gates.length > 0) {
    const busy = gates.filter(({ state }) => state !== 'closed');
    return (
      <section className="now" aria-label={t.crossings}>
        <h2>{t.crossings}</h2>
        {busy.length === 0 && <p>{t.allClosed}</p>}
        <ul ref={cover} className="gates">
          {busy
            .sort((a, b) => b.since - a.since)
            .map((gate) => (
              // A new state is news, so it comes in again at the top.
              <li key={gate.name.en + gate.state}>
                <button
                  type="button"
                  data-state={gate.state}
                  onClick={() => atlas.approach(gate.at)}
                >
                  <time>{gateClock(gate, atlas.clock.now, locale)}</time>
                  <span>
                    {tr(gate.name)}
                    <small>{t.gates[gate.state]}</small>
                  </span>
                </button>
              </li>
            ))}
        </ul>
      </section>
    );
  }
  if (happenings.length === 0) return null;
  const shown = [...happenings].sort((a, b) => b.record.start - a.record.start);
  return (
    <section className="now" aria-label={t.now}>
      <h2>{t.now}</h2>
      <ul ref={cover}>
        {shown.map(({ record }) => {
          const style = atlas.marks.styleOf(record.kind);
          return (
            <li key={record.id}>
              <button
                type="button"
                aria-current={record.id === selection}
                onClick={() => atlas.select(record.id)}
              >
                <span style={{ color: style.color }}>
                  <Icon name={style.glyph} size={18} />
                </span>
                <span>
                  {tr(record.title)}
                  <small>{when(record, end - start > 365 * 12 ? 'year' : 'day', locale)}</small>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
