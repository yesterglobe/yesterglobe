import type { Manifest } from '@atlas/format';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Atlas, permalink } from '../engine/atlas.ts';
import { api } from '../engine/data/api.ts';
import { narrator } from '../voice/narrator.ts';
import { About } from './About.tsx';
import { AtlasContext, useAtlas, useLocale, useValue } from './context.ts';
import { DateReadout } from './DateReadout.tsx';
import { Detail } from './Detail.tsx';
import { dictionaries, preferredLocale } from './i18n.ts';
import { Icon } from './icons.tsx';
import { REPOSITORY } from './links.ts';
import { Now } from './Now.tsx';
import { Search } from './Search.tsx';
import { Story } from './Story.tsx';
import { Timeline } from './Timeline.tsx';
import { Tools } from './Tools.tsx';
import { toIso, years } from './time.ts';

export function App() {
  const stage = useRef<HTMLDivElement>(null);
  const [atlas, setAtlas] = useState<Atlas | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const t = dictionaries[preferredLocale()];

  useEffect(() => {
    let created: Atlas | null = null;
    let cancelled = false;
    (async () => {
      if (!document.createElement('canvas').getContext('webgl2')) throw new Error(t.noWebgl);
      const manifest: Manifest = await api.manifest();
      if (cancelled || !stage.current) return;
      created = await Atlas.create(stage.current, manifest, preferredLocale());
      if (cancelled) return created.dispose();
      // Handy in the console, and used by the end-to-end tests.
      Object.assign(window, { atlas: created });
      setAtlas(created);
    })().catch((error) => {
      console.error(error);
      if (!cancelled)
        setProblem(
          error instanceof Error && error.message === t.noWebgl ? error.message : t.failed,
        );
    });
    return () => {
      cancelled = true;
      created?.dispose();
    };
  }, [t]);

  return (
    <>
      <div className="stage" ref={stage} />
      {problem ? (
        <div className="splash">
          <p>{problem}</p>
          <button type="button" className="solid" onClick={() => location.reload()}>
            {t.retry}
          </button>
        </div>
      ) : atlas ? (
        <AtlasContext value={atlas}>
          <Interface />
        </AtlasContext>
      ) : (
        <div className="splash">
          <p>{t.loading}</p>
        </div>
      )}
    </>
  );
}

type Mode = { type: 'intro' } | { type: 'explore' } | { type: 'story'; id: string };

function Interface() {
  const atlas = useAtlas();
  const { t, locale } = useLocale();
  const ready = useValue(atlas.ready);
  const selection = useValue(atlas.selection);
  const [link] = useState(() => permalink.read());
  const [mode, setMode] = useState<Mode>(() => {
    const { locale: _, story, ...place } = link;
    // A story that no longer exists must not leave an empty screen.
    if (story && atlas.manifest.stories.some((s) => s.id === story))
      return { type: 'story', id: story };
    return { type: Object.keys(place).length > 0 ? 'explore' : 'intro' };
  });
  const [dialog, setDialog] = useState<'search' | 'about' | null>(null);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  useEffect(() => {
    if (!ready) return;
    if (link.flat) atlas.setFlat(true);
    if (link.view) atlas.map.jumpTo({ center: link.view.center, zoom: link.view.zoom });
    if (link.time !== undefined) {
      atlas.focusTime(link.time, link.span ?? 365 * 30);
      atlas.clock.seek(link.time);
    }
    if (link.record) {
      if (link.time === undefined) void atlas.visit(link.record);
      else atlas.select(link.record);
    }
  }, [atlas, ready, link]);

  // The start page is the atlas itself: history runs, the globe turns.
  useEffect(() => {
    if (!ready || mode.type !== 'intro') return;
    atlas.showcase(true);
    return () => atlas.showcase(false);
  }, [atlas, ready, mode.type]);

  useEffect(() => {
    const side =
      mode.type === 'story' || mode.type === 'intro' ? 'left' : selection ? 'right' : null;
    atlas.setInset(side);
  }, [atlas, mode.type, selection]);

  useEffect(() => {
    // Until then the address still holds what the visitor asked for.
    if (!ready || mode.type === 'intro') return;
    const timer = setInterval(() => {
      const { start, end } = atlas.window.get();
      if (!atlas.clock.moving && !atlas.map.isMoving())
        permalink.write(atlas, toIso(atlas.clock.now), end - start);
    }, 700);
    return () => clearInterval(timer);
  }, [atlas, ready, mode.type]);

  useKeys(mode.type === 'explore' && dialog === null, () => setDialog('search'));
  const exitStory = useCallback(() => setMode({ type: 'explore' }), []);
  const { stories, legal } = atlas.manifest;

  return (
    <div
      className="interface"
      data-mode={mode.type}
      data-ready={ready}
      data-detail={selection !== null}
    >
      <div className="shade" />
      <header className="masthead">
        <button type="button" className="wordmark" onClick={() => setMode({ type: 'intro' })}>
          Yesterglobe
        </button>
        <button type="button" className="text find" onClick={() => setDialog('search')}>
          <Icon name="search" size={18} />
          <span>{t.search}</span>
        </button>
      </header>
      <Tools onAbout={() => setDialog('about')} />
      {mode.type === 'explore' && <Now />}
      {mode.type === 'explore' && <Detail />}
      {mode.type === 'story' && (
        <Story
          key={mode.id}
          id={mode.id}
          onOpen={(id) => setMode({ type: 'story', id })}
          onExit={exitStory}
        />
      )}
      {mode.type === 'intro' && (
        <main className="intro">
          <h1>Yesterglobe</h1>
          <p className="tagline">{t.tagline}</p>
          <p className="lead">{t.lead}</p>
          <div className="enter">
            {stories.length > 0 && (
              <div className="tales">
                {stories.map((story, i) => (
                  <button
                    key={story.id}
                    type="button"
                    className={i === 0 ? 'solid' : 'outline'}
                    onClick={() => {
                      narrator.wake();
                      setMode({ type: 'story', id: story.id });
                    }}
                  >
                    <span>
                      {story.title[locale] ?? story.title.en}
                      <small>{years(story, locale)}</small>
                    </span>
                    <Icon name="right" size={18} />
                  </button>
                ))}
              </div>
            )}
            <button
              type="button"
              className={stories.length > 0 ? 'text' : 'solid'}
              onClick={() => {
                atlas.settle();
                setMode({ type: 'explore' });
              }}
            >
              {t.explore}
            </button>
            {stories.length > 0 && <Aloud />}
          </div>
          <p className="legal">
            <a href={`/${locale}/`}>{t.aboutProject}</a>
            <a href={REPOSITORY}>{t.github}</a>
            {legal && <a href={`${legal}?lang=${locale}`}>{t.legal}</a>}
          </p>
        </main>
      )}
      <div className="foot">
        <DateReadout />
        <Timeline />
      </div>
      <Tip />
      {dialog === 'search' && <Search onClose={() => setDialog(null)} />}
      {dialog === 'about' && <About onClose={() => setDialog(null)} />}
    </div>
  );
}

/** Decides before a story begins whether it speaks. */
function Aloud() {
  const { t } = useLocale();
  const wanted = useValue(narrator.wanted);
  return (
    <button
      type="button"
      className="text aloud"
      role="switch"
      aria-checked={wanted}
      onClick={() => narrator.want(!wanted)}
    >
      <Icon name={wanted ? 'voice' : 'mute'} />
      {t.readStories}
    </button>
  );
}

function Tip() {
  const hover = useValue(useAtlas().hover);
  if (!hover) return null;
  return (
    <div className="tip" style={{ transform: `translate(${hover.x}px, ${hover.y}px)` }}>
      <b>{hover.title}</b>
      {hover.detail}
    </div>
  );
}

function useKeys(active: boolean, onSearch: () => void) {
  const atlas = useAtlas();
  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        return onSearch();
      }
      if (
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        (event.target as HTMLElement).closest('input, select, dialog')
      )
        return;
      const { start, end } = atlas.window.get();
      const span = end - start;
      const zoom = (factor: number) => {
        const { now } = atlas.clock;
        atlas.setWindow({ start: now - (now - start) * factor, end: now + (end - now) * factor });
      };
      const actions: Record<string, () => void> = {
        ' ': () => atlas.clock.toggle(),
        ArrowRight: () => atlas.clock.seek(atlas.clock.now + span / 60),
        ArrowLeft: () => atlas.clock.seek(atlas.clock.now - span / 60),
        ArrowUp: () => zoom(0.7),
        ArrowDown: () => zoom(1.4),
        n: () => atlas.step(1),
        p: () => atlas.step(-1),
        g: () => atlas.setFlat(!atlas.flat.get()),
        '/': onSearch,
        Escape: () => atlas.select(null),
      };
      const action = actions[event.key];
      // A focused button keeps the space bar for itself.
      if (!action || (event.key === ' ' && (event.target as HTMLElement).closest('button'))) return;
      event.preventDefault();
      event.stopPropagation();
      action();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [atlas, active, onSearch]);
}
