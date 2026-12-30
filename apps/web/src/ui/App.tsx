import type { Manifest } from '@atlas/format';
import { Component, type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { Atlas, permalink } from '../engine/atlas.ts';
import { api } from '../engine/data/api.ts';
import { around, spanOf } from '../engine/window.ts';
import { narrator } from '../voice/narrator.ts';
import { About } from './About.tsx';
import { AtlasContext, useAtlas, useLocale, useValue } from './context.ts';
import { DateReadout } from './DateReadout.tsx';
import { Detail } from './Detail.tsx';
import { Instruments, Log } from './Flight.tsx';
import { dictionaries, preferredLocale } from './i18n.ts';
import { Icon } from './icons.tsx';
import { REPOSITORY } from './links.ts';
import { Now } from './Now.tsx';
import { paged, stepped } from './periods.ts';
import { Search } from './Search.tsx';
import { Section } from './Section.tsx';
import { SinkingLog, Tally } from './Sinking.tsx';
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
        <Problem text={problem} />
      ) : atlas ? (
        <AtlasContext value={atlas}>
          <Guard otherwise={<Problem text={t.broken} />}>
            <Interface />
          </Guard>
        </AtlasContext>
      ) : (
        <div className="splash">
          <p>{t.loading}</p>
        </div>
      )}
    </>
  );
}

function Problem({ text }: { text: string }) {
  const t = dictionaries[preferredLocale()];
  return (
    <div className="splash">
      <p>{text}</p>
      <button type="button" className="solid" onClick={() => location.reload()}>
        {t.retry}
      </button>
    </div>
  );
}

/** Without it one mistake in the interface takes everything away and leaves a black page. */
class Guard extends Component<{ children: ReactNode; otherwise: ReactNode }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    return this.state.failed ? this.props.otherwise : this.props.children;
  }
}

type Mode = { type: 'intro' } | { type: 'explore' } | { type: 'story'; id: string };

function Interface() {
  const atlas = useAtlas();
  const { t, locale } = useLocale();
  const ready = useValue(atlas.ready);
  const selection = useValue(atlas.selection);
  const aboard = useValue(atlas.aboard)?.type;
  const [link] = useState(() => permalink.read());
  const [mode, setMode] = useState<Mode>(() => {
    const { locale: _, story, ...place } = link;
    // A story that no longer exists must not leave an empty screen.
    if (story && atlas.manifest.stories.some((s) => s.id === story))
      return { type: 'story', id: story };
    return { type: Object.keys(place).length > 0 ? 'explore' : 'intro' };
  });
  const [dialog, setDialog] = useState<'search' | 'about' | null>(null);
  const [typing, setTyping] = useState(false);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  useEffect(() => {
    if (!ready) return;
    if (link.flat) atlas.setFlat(true);
    if (link.view) atlas.place(link.view);
    if (link.time !== undefined) {
      atlas.focusTime(link.time, link.span ?? 365 * 30);
      atlas.clock.seek(link.time);
    }
    if (link.fly !== undefined && atlas.flies(link.record)) {
      void atlas.join(link.record, link.fly);
    } else if (link.record) {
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
      if (!atlas.arriving && !atlas.clock.moving && !atlas.map.isMoving())
        permalink.write(atlas, toIso(atlas.clock.now, end - start <= 2), end - start);
    }, 700);
    return () => clearInterval(timer);
  }, [atlas, ready, mode.type]);

  const exploring = mode.type === 'explore';
  useKeys(
    exploring && dialog === null,
    useCallback(() => setDialog('search'), []),
    useCallback(() => setTyping(true), []),
  );
  const exitStory = useCallback(() => setMode({ type: 'explore' }), []);
  const explore = useCallback(() => {
    atlas.settle();
    setMode({ type: 'explore' });
  }, [atlas]);
  // Whoever takes hold of the timeline on the start page is exploring already.
  const grab = mode.type === 'intro' ? explore : undefined;
  const { stories, legal } = atlas.manifest;

  return (
    <div
      className="interface"
      data-mode={mode.type}
      data-ready={ready}
      data-detail={selection !== null}
      data-aboard={aboard !== undefined}
      data-ship={aboard}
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
      {mode.type === 'explore' &&
        (aboard === 'voyage' ? <Log /> : aboard === 'sinking' ? <SinkingLog /> : <Now />)}
      {mode.type !== 'intro' && <Section />}
      {mode.type === 'explore' && <Detail />}
      {mode.type !== 'intro' && (aboard === 'sinking' ? <Tally /> : <Instruments />)}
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
              onClick={explore}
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
      <div className="foot" onPointerDownCapture={grab} onWheelCapture={grab}>
        {mode.type !== 'intro' && <Legend />}
        <DateReadout typing={typing} onType={exploring ? setTyping : undefined} />
        <Timeline />
      </div>
      <Tip />
      {dialog === 'search' && <Search onClose={() => setDialog(null)} />}
      {dialog === 'about' && <About onClose={() => setDialog(null)} />}
    </div>
  );
}

/** A legend can take several lines on a phone. A story keeps as far above it as it is high. */
function clear(legend: HTMLParagraphElement) {
  const root = document.documentElement.style;
  const tell = () => root.setProperty('--legend', `${legend.offsetHeight}px`);
  // The first report comes a picture later, and until then the legend would lie on the buttons.
  tell();
  const observer = new ResizeObserver(tell);
  observer.observe(legend);
  return () => {
    observer.disconnect();
    root.removeProperty('--legend');
  };
}

/** What stripes and lights on the map mean, for as long as there are any. */
function Legend() {
  const { t } = useLocale();
  const { peopled, lit: lights, aboard, quarter } = useAtlas();
  const striped = useValue(peopled);
  const lit = useValue(lights);
  const ship = useValue(aboard);
  const houses = useValue(quarter);
  if (ship) {
    const { legend } = ship.type === 'voyage' ? t.flight : t.sinking;
    return (
      <p ref={clear} className="legend plain">
        {legend}
      </p>
    );
  }
  if (houses) {
    const { legend } = houses.eruption ? t.eruption : houses.fire ? t.fire : t.outbreak;
    return (
      <p ref={clear} className="legend lit">
        {legend}
      </p>
    );
  }
  if (!striped && !lit) return null;
  return (
    <p ref={clear} className={lit ? 'legend lit' : 'legend'}>
      {striped && !lit ? t.peopled[striped] : t.staged}
    </p>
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
  // Next to the pointer, but never beyond the edge of the window.
  const x = `min(${hover.x}px, 100vw - 100% - 24px)`;
  const y = `min(${hover.y}px, 100vh - 100% - 24px)`;
  return (
    <div className="tip" style={{ transform: `translate(${x}, ${y})` }}>
      <b>{hover.title}</b>
      {hover.detail}
    </div>
  );
}

function useKeys(active: boolean, onSearch: () => void, onType: () => void) {
  const atlas = useAtlas();
  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        return onSearch();
      }
      const target = event.target as HTMLElement;
      if (event.metaKey || event.ctrlKey || event.altKey || target.closest('input, select, dialog'))
        return;
      // The browser closes an open panel by itself.
      if (event.key === 'Escape' && document.querySelector(':popover-open')) return;
      const { clock } = atlas;
      const step = (direction: 1 | -1) => {
        const span = spanOf(atlas.window.get());
        clock.seek(stepped(clock.now, span, direction, event.shiftKey));
        // The needle takes the scale along when it leaves the window.
        const { start, end } = atlas.window.get();
        if (clock.now < start || clock.now > end) atlas.glideWindow(around(clock.now, span));
      };
      const actions: Record<string, () => void> = {
        ' ': () => clock.toggle(),
        ArrowRight: () => step(1),
        ArrowLeft: () => step(-1),
        ArrowUp: () => atlas.zoomStep('in'),
        ArrowDown: () => atlas.zoomStep('out'),
        '+': () => atlas.zoomStep('in'),
        '=': () => atlas.zoomStep('in'),
        '-': () => atlas.zoomStep('out'),
        0: () => atlas.resizeWindow(atlas.manifest.extent, true),
        PageDown: () => atlas.leaf(paged(atlas.aim, 1)),
        PageUp: () => atlas.leaf(paged(atlas.aim, -1)),
        Home: () => clock.seek(atlas.window.get().start),
        End: () => clock.seek(atlas.window.get().end),
        d: onType,
        n: () => atlas.step(1),
        p: () => atlas.step(-1),
        g: () => atlas.setFlat(!atlas.flat.get()),
        '/': onSearch,
        Escape: () => (atlas.aboard.get() ? atlas.disembark() : atlas.select(null)),
      };
      const action = actions[event.key];
      // A focused button keeps the space bar for itself.
      if (!action || (event.key === ' ' && target.closest('button'))) return;
      event.preventDefault();
      event.stopPropagation();
      action();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [atlas, active, onSearch, onType]);
}
