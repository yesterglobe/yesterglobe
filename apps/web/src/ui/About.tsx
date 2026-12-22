import { Fragment, useEffect, useRef } from 'react';
import { useAtlas, useLocale } from './context.ts';
import { Icon } from './icons.tsx';
import { REPOSITORY } from './links.ts';

export function About({ onClose }: { onClose: () => void }) {
  const atlas = useAtlas();
  const { t, tr, locale } = useLocale();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const { datasets, format, revision, counts, voices, legal } = atlas.manifest;
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: Escape closes a modal dialog by itself.
    <dialog
      ref={dialog}
      className="about"
      onClose={onClose}
      onClick={(event) => event.target === dialog.current && onClose()}
      aria-label={t.about}
    >
      <button type="button" className="icon close" onClick={onClose} aria-label={t.close}>
        <Icon name="close" />
      </button>
      <h2>{t.about}</h2>
      <p>{t.aboutText}</p>
      <ul>
        {datasets.map((d) => (
          <li key={d.id}>
            <h3>{tr(d.title)}</h3>
            <p>{tr(d.description)}</p>
            <small>
              {d.homepage ? (
                <a href={d.homepage} target="_blank" rel="noreferrer">
                  {d.attribution}
                </a>
              ) : (
                d.attribution
              )}
              , {d.license}
            </small>
          </li>
        ))}
        <li>
          <h3>Natural Earth, Mapzen Terrain Tiles</h3>
          <small>
            <a href="https://www.naturalearthdata.com" target="_blank" rel="noreferrer">
              Natural Earth
            </a>
            , Public Domain ·{' '}
            <a
              href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md"
              target="_blank"
              rel="noreferrer"
            >
              Terrain Tiles: Mapzen, USGS, NASA, ESA et al.
            </a>
          </small>
        </li>
        <li>
          <h3>{t.voices}</h3>
          <p>{t.voicesText}</p>
          <small>
            {Object.values(voices).map((voice, i) => (
              <Fragment key={voice.name}>
                {i > 0 && ' · '}
                <a href={voice.homepage} target="_blank" rel="noreferrer">
                  {voice.name}: {voice.attribution}
                </a>
                , {voice.license}
              </Fragment>
            ))}
          </small>
        </li>
      </ul>
      <h2>{t.joinIn}</h2>
      <p>{t.joinInText}</p>
      <p className="ways">
        <a href={`/${locale}/docs`}>{t.joinInLink}</a>
        <a href={REPOSITORY}>{t.github}</a>
      </p>
      <h2>{t.shortcuts}</h2>
      <dl className="keys">
        {t.keys.map(([key, what]) => (
          <div key={key}>
            <dt>{key}</dt>
            <dd>{what}</dd>
          </div>
        ))}
      </dl>
      {legal && (
        <p>
          <a href={`${legal}?lang=${locale}`}>{t.legal}</a>
        </p>
      )}
      <p className="origin">
        Format {format} · {revision} · {counts.records.toLocaleString()} /{' '}
        {counts.territories.toLocaleString()}
      </p>
    </dialog>
  );
}
