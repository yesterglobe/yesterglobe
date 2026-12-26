import { formatDate } from '@atlas/chronology';
import type { I18nText, RecordDetail } from '@atlas/format';
import { useEffect, useState } from 'react';
import { type Article, api } from '../engine/data/api.ts';
import { holderOf } from '../engine/labels.ts';
import { useAtlas, useLocale, useValue } from './context.ts';
import { Icon } from './icons.tsx';
import { articleOf, correctionForm } from './links.ts';
import { when } from './time.ts';

export function Detail() {
  const atlas = useAtlas();
  const id = useValue(atlas.selection);
  const { t } = useLocale();
  const [detail, setDetail] = useState<RecordDetail | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
    if (!id) return setDetail(null);
    let current = true;
    api.record(id).then(
      (d) => current && setDetail(d),
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, [id]);
  if (!id) return null;
  const shown = detail?.record.id === id ? detail : null;
  return (
    <aside className="detail" key={id}>
      {/* Stays where it is, so that nothing scrolls below the button or the menu above it. */}
      <div className="bar">
        {shown && <Kind id={shown.record.kind} />}
        <button
          type="button"
          className="icon close"
          onClick={() => atlas.select(null)}
          aria-label={t.close}
          title={t.close}
        >
          <Icon name="close" />
        </button>
      </div>
      <div className="content">
        {failed && <p className="problem">{t.failed}</p>}
        {shown && <Body detail={shown} />}
      </div>
    </aside>
  );
}

function Kind({ id }: { id: string }) {
  const atlas = useAtlas();
  const { tr } = useLocale();
  const { color, glyph } = atlas.marks.styleOf(id);
  return (
    <p className="kind" style={{ color }}>
      <Icon name={glyph} size={18} />
      {tr(atlas.manifest.kinds[id]?.label)}
    </p>
  );
}

function Body({ detail }: { detail: RecordDetail }) {
  const atlas = useAtlas();
  const { t, tr, locale } = useLocale();
  const { record, time, sources, related, dataset, summary } = detail;
  const { narrative, media, metrics, parties } = record.components;
  const [article, setArticle] = useState<Article | null>(null);
  const hasArticle = Boolean(record.links?.wikipedia?.[locale]);

  useEffect(() => {
    setArticle(null);
    if (!hasArticle) return;
    const stop = new AbortController();
    api.article(record.id, locale, stop.signal).then(setArticle, () => {});
    return () => stop.abort();
  }, [record.id, locale, hasArticle]);

  const picture = media?.find((m) => m.type === 'image');
  const from = formatDate(time.start, locale);
  // Without an end it is not over yet.
  const to = time.end && formatDate(time.end, locale);
  const names = new Map(related.map((r) => [r.record.id, r.record.title]));
  const actorName = (id: string) =>
    tr(names.get(id) ?? holderOf(atlas.territories.active, id)?.name) || id;
  const links = related.filter((r) =>
    ['part-of', 'caused-by', 'follows', 'about'].includes(r.type),
  );
  // The text goes on where the summary ends, so both are needed.
  const lede = narrative && tr(record.summary);
  const text = narrative ? tr(narrative.body) : tr(record.summary);
  const page = articleOf(detail, locale);

  return (
    <>
      {(record.components['x-scene'] !== undefined || atlas.flies(record.id)) && (
        <button
          type="button"
          className="solid play-scene"
          onClick={() => {
            void atlas.stage(detail).then(() => {
              atlas.autoRate.set(true);
              atlas.clock.play();
            });
          }}
        >
          <Icon name="play" />
          {record.components['x-voyage'] !== undefined ? t.flight.board : t.playScene}
        </button>
      )}
      <figure className="picture">
        {picture ? (
          <img
            src={`/v1/media/${encodeURIComponent(picture.commons)}?w=960`}
            alt={tr(picture.caption)}
          />
        ) : (
          article?.picture && (
            <img
              src={`/v1/records/${encodeURIComponent(record.id)}/picture?lang=${locale}`}
              alt=""
            />
          )
        )}
        {(picture || article?.picture) && (
          <figcaption>
            {picture ? `${tr(picture.caption)} ` : ''}
            <cite>
              {picture
                ? `${picture.credit}, ${picture.license}`
                : `${article?.picture?.credit}, ${article?.picture?.license}`}
            </cite>
          </figcaption>
        )}
      </figure>
      <header>
        <h2>{tr(record.title)}</h2>
        <p className="when">
          {to === null ? t.since(from) : to === from ? from : `${from} – ${to}`}
          {tr(record.components.place?.name) && <span> · {tr(record.components.place?.name)}</span>}
        </p>
      </header>

      <div className="prose">
        {lede && <p className="lede">{lede}</p>}
        {text.split(/\n\s*\n/).map((p) => (
          <p key={p.slice(0, 40)}>{p}</p>
        ))}
        {narrative?.significance && <p>{tr(narrative.significance)}</p>}
        {narrative?.note && <Note text={narrative.note} />}
      </div>

      {parties && parties.length > 0 && (
        <section>
          <h3>{t.parties}</h3>
          <dl className="pairs">
            {parties.map((p) => (
              <div key={p.actor + p.role}>
                <dt>{actorName(p.actor)}</dt>
                <dd>{t.roles[p.role]}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {metrics && metrics.length > 0 && (
        <section>
          <h3>{t.numbers}</h3>
          <dl className="numbers">
            {metrics.map((m) => (
              <div key={`${m.measure}${m.of}${m.low}${m.best}`}>
                <dt>
                  {t.measures[m.measure]}
                  {m.of && <span> · {actorName(m.of)}</span>}
                </dt>
                <dd>{amount(m, locale)}</dd>
                {m.note && <Note text={m.note} />}
              </div>
            ))}
          </dl>
        </section>
      )}

      {article && (
        <section>
          <h3>{t.fromWikipedia}</h3>
          {!narrative && (
            <div className="prose">
              <p>{article.extract}</p>
            </div>
          )}
          <a className="out" href={article.url} target="_blank" rel="noreferrer">
            {t.readMore}
            <Icon name="link" size={16} />
          </a>
          {!narrative && <small className="license">{article.license}</small>}
        </section>
      )}

      {links.length > 0 && (
        <section>
          <h3>{t.context}</h3>
          <ul className="links">
            {links
              .sort((a, b) => a.record.start - b.record.start)
              .slice(0, 14)
              .map((r) => (
                <li key={r.type + r.direction + r.record.id}>
                  <button type="button" onClick={() => void atlas.visit(r.record.id)}>
                    <time>{when(r.record, 'day', locale)}</time>
                    {tr(r.record.title)}
                  </button>
                </li>
              ))}
          </ul>
        </section>
      )}

      <footer>
        <h3>{t.sources}</h3>
        <ul className="sources">
          {record.sources?.map((s) => {
            const source = s.source ? sources[s.source] : undefined;
            const title = s.title ?? source?.title ?? s.url;
            const url = s.url ?? source?.url;
            return (
              <li key={`${s.source}${s.url}${s.title}${s.locator}`}>
                {url ? (
                  <a href={url} target="_blank" rel="noreferrer">
                    {title}
                  </a>
                ) : (
                  title
                )}
                {s.locator && `, ${s.locator}`}
              </li>
            );
          })}
        </ul>
        <p className="origin">
          <b>{t.confidence[summary.confidence]}.</b>{' '}
          {dataset.origin === 'curated' ? t.curated : t.imported}
          <br />
          {t.file}: {tr(dataset.title)} <code>{record.id}</code>
        </p>
        <p className="ways">
          <a href={correctionForm(record.id)} target="_blank" rel="noreferrer">
            {t.report}
          </a>
          {page && <a href={page}>{t.article}</a>}
        </p>
      </footer>
    </>
  );
}

function Note({ text }: { text: I18nText }) {
  const { tr } = useLocale();
  return <p className="note">{tr(text)}</p>;
}

function amount(
  m: { low?: number | undefined; best?: number | undefined; high?: number | undefined },
  locale: string,
): string {
  const f = (n: number) => n.toLocaleString(locale);
  if (m.low !== undefined && m.high !== undefined && m.low !== m.high)
    return `${f(m.low)} – ${f(m.high)}`;
  return f(m.best ?? m.high ?? m.low ?? 0);
}
