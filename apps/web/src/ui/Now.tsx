import { useAtlas, useLocale, useValue } from './context.ts';
import { Icon } from './icons.tsx';
import { when } from './time.ts';

/** What is going on right now, for everyone who does not want to search the map for it. */
export function Now() {
  const atlas = useAtlas();
  const { t, tr, locale } = useLocale();
  const happenings = useValue(atlas.happenings);
  const selection = useValue(atlas.selection);
  const { start, end } = useValue(atlas.window);
  if (happenings.length === 0) return null;
  const shown = [...happenings].sort((a, b) => b.record.start - a.record.start);
  return (
    <section className="now" aria-label={t.now}>
      <h2>{t.now}</h2>
      <ul>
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
