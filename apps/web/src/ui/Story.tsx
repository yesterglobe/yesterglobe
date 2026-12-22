import { type Instant, type Locale, parseSpan } from '@atlas/chronology';
import type { ComponentData, RecordDetail, RecordSummary } from '@atlas/format';
import { type Script, type Sentence, script } from '@atlas/speech';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LayerName } from '../engine/atlas.ts';
import { api } from '../engine/data/api.ts';
import { narrator } from '../voice/narrator.ts';
import { typeset, useAtlas, useLocale, useValue } from './context.ts';
import { Icon } from './icons.tsx';

type Step = NonNullable<ComponentData['story']>['steps'][number];

/** Seconds before time starts to run, while the camera is on its way. */
const ARRIVE = 1.5;
/** Words that people read in a second, on the slow side. */
const READING = 2.9;
/** Seconds of quiet after the last word, before the page turns. */
const QUIET = 1.4;

function bounds(step: Step): { start: Instant; end: Instant } {
  const span = parseSpan(step.time);
  const start = span.start.earliest;
  return { start, end: span.end?.latest ?? start + 1 };
}

/** How long a page stays after its stretch of time has passed: long enough to finish reading. */
function rest(step: Step, locale: Locale): number {
  const words = (step.text[locale] ?? step.text.en ?? '').split(/\s+/).length;
  return Math.max(3, words / READING - step.seconds - ARRIVE);
}

/** The heading and the paragraphs of a page, each as the voice will say it. */
function pages(step: Step | undefined, locale: Locale): Script[] {
  if (!step) return [];
  const text = step.text[locale] ?? step.text.en ?? '';
  return [step.heading[locale] ?? step.heading.en ?? '', ...text.split(/\n\s*\n/)].map((part) =>
    script(part, locale),
  );
}

/** A guided story: each step moves the camera, then lets a stretch of time run. */
export function Story({
  id,
  next,
  onOpen,
  onExit,
}: {
  id: string;
  next: RecordSummary | undefined;
  onOpen: (id: string) => void;
  onExit: () => void;
}) {
  const atlas = useAtlas();
  const { t, tr, locale } = useLocale();
  const [detail, setDetail] = useState<RecordDetail | null>(null);
  const [index, setIndex] = useState(0);
  const [running, setRunning] = useState(true);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    api.record(id).then(setDetail, onExit);
  }, [id, onExit]);

  const steps = detail?.record.components.story?.steps ?? [];
  const step = steps[index];
  const last = index >= steps.length - 1;

  const parts = useMemo(() => pages(step, locale), [step, locale]);
  const audible = useValue(narrator.voice.locales).includes(locale);
  const reading = useValue(narrator.wanted) && audible;

  const go = useCallback((i: number) => setIndex(Math.max(0, i)), []);

  const turn = useCallback(() => {
    if (last) setRunning(false);
    else setIndex((i) => i + 1);
  }, [last]);

  useEffect(() => {
    if (!step) return;
    const { start, end } = bounds(step);
    atlas.select(null);
    atlas.marks.highlight = step.focus ?? null;
    if (step.layers) {
      for (const name of Object.keys(atlas.layers.get()) as LayerName[])
        atlas.setLayer(name, step.layers.includes(name));
    }
    atlas.clock.pause();
    atlas.focusTime((start + end) / 2, Math.max(12, (end - start) * 1.7));
    atlas.clock.seek(start);
    atlas.fly(
      {
        center: step.view.center,
        zoom: atlas.fitZoom(step.view.zoom),
        pitch: step.view.pitch ?? 0,
        bearing: step.view.bearing ?? 0,
      },
      3.2,
    );
    setRunning(true);
  }, [atlas, step]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new page or language starts over
  useEffect(() => narrator.rewind(), [parts]);

  // Time runs to the end of the step while the voice reads. When both are through, the page
  // turns, and without a voice it also waits for the reader.
  useEffect(() => {
    if (!running || !step) return;
    const { start, end } = bounds(step);
    const sentences = parts.flat();
    const told = !reading || narrator.position.get().sentence >= sentences.length;
    if (last && told && atlas.clock.now >= end - 1e-6) {
      // Play on the last page, after everything has been said, means once more.
      atlas.clock.seek(start);
      narrator.rewind();
    }
    const now = atlas.clock.now;
    const open = new Set(reading ? ['time', 'voice'] : ['time']);
    const finish = (part: string, wait: number) => {
      open.delete(part);
      if (open.size === 0) timer.current = setTimeout(turn, wait * 1000);
    };
    const run = () => {
      const from = atlas.clock.now;
      const seconds = (step.seconds * (end - from)) / (end - start);
      const wait = reading ? QUIET : rest(step, locale);
      atlas.clock.glide(from, end, seconds, () => finish('time', wait));
    };
    // The camera gets a head start when the step begins, but not when it resumes.
    if (now >= end - 1e-6) finish('time', reading ? QUIET : 0.6);
    else if (now > start + 1e-6) run();
    else timer.current = setTimeout(run, ARRIVE * 1000);
    const silence = reading
      ? narrator.read(sentences, locale, () => finish('voice', QUIET))
      : undefined;
    return () => {
      silence?.();
      clearTimeout(timer.current);
      atlas.clock.pause();
    };
  }, [atlas, step, last, parts, locale, running, reading, turn]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (event.metaKey || event.ctrlKey || event.altKey || target.closest('dialog')) return;
      if (event.key === 'ArrowRight' && !last) go(index + 1);
      else if (event.key === 'ArrowLeft') go(index - 1);
      else if (event.key === 'Escape') onExit();
      else if (event.key === 'v' && audible) narrator.want(!reading);
      else if (event.key === ' ' && !target.closest('button')) setRunning((r) => !r);
      else return;
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [go, index, last, onExit, audible, reading]);

  if (!detail || !step) return null;
  // A screen reader stays quiet while the atlas itself is speaking.
  return (
    <article className="story" aria-live={reading ? 'off' : 'polite'} data-reading={reading}>
      <div className="progress">
        {steps.map((s, i) => (
          <button
            key={tr(s.heading)}
            type="button"
            aria-label={`${t.chapter} ${i + 1}: ${tr(s.heading)}`}
            aria-current={i === index ? 'step' : undefined}
            data-state={i < index ? 'done' : i === index ? 'now' : 'next'}
            style={
              {
                '--seconds': `${ARRIVE + step.seconds + rest(step, locale)}s`,
                '--run': running ? 'running' : 'paused',
              } as React.CSSProperties
            }
            onClick={() => go(i)}
          />
        ))}
      </div>
      <p className="over">{tr(detail.record.title)}</p>
      <div key={index} className="page">
        {reading ? (
          <Captions parts={parts} />
        ) : (
          <>
            <h2>{tr(step.heading)}</h2>
            {tr(step.text)
              .split(/\n\s*\n/)
              .map((p) => (
                <p key={p.slice(0, 40)}>{p}</p>
              ))}
          </>
        )}
      </div>
      <div className="actions">
        <button
          type="button"
          className="icon"
          onClick={() => go(index - 1)}
          disabled={index === 0}
          aria-label={t.back}
          title={t.back}
        >
          <Icon name="left" />
        </button>
        <button
          type="button"
          className="icon"
          aria-label={running ? t.pause : t.play}
          title={running ? t.pause : t.play}
          onClick={() => setRunning(!running)}
        >
          <Icon name={running ? 'pause' : 'play'} />
        </button>
        {audible && (
          <button
            type="button"
            className="icon"
            aria-pressed={reading}
            aria-label={t.readAloud}
            title={t.readAloud}
            onClick={() => narrator.want(!reading)}
          >
            <Icon name={reading ? 'voice' : 'mute'} />
          </button>
        )}
        {last ? (
          <button
            type="button"
            className="solid"
            title={next && tr(next.title)}
            onClick={() => (next ? onOpen(next.id) : onExit())}
          >
            {next ? t.nextStory : t.explore}
          </button>
        ) : (
          <button
            type="button"
            className="icon"
            onClick={() => go(index + 1)}
            aria-label={t.forward}
            title={t.forward}
          >
            <Icon name="right" />
          </button>
        )}
        <span className="count">
          {index + 1} / {steps.length}
        </span>
        <button type="button" className="text exit" onClick={onExit}>
          {t.exitStory}
        </button>
      </div>
    </article>
  );
}

/** The page while it is read aloud: the sentence stands out, and in it the word. */
function Captions({ parts }: { parts: Script[] }) {
  const position = useValue(narrator.position);
  const now = useRef<HTMLSpanElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: follows the voice down a long page
  useEffect(() => {
    // In braces, because newer browsers return a promise that React would take for a cleanup.
    now.current?.scrollIntoView({ block: 'nearest' });
  }, [position.sentence]);

  let first = 0;
  return parts.map((sentences, i) => {
    const offset = first;
    first += sentences.length;
    const Tag = i === 0 ? 'h2' : 'p';
    return (
      <Tag key={i === 0 ? 'heading' : sentences[0]?.spoken}>
        {sentences.map((sentence, j) => {
          const at = offset + j;
          const current = at === position.sentence;
          return (
            <Fragment key={at}>
              {j > 0 && ' '}
              <span
                ref={current ? now : undefined}
                data-state={at < position.sentence ? 'said' : current ? 'now' : 'next'}
              >
                {current ? <Words sentence={sentence} word={position.word} /> : written(sentence)}
              </span>
            </Fragment>
          );
        })}
      </Tag>
    );
  });
}

const written = (sentence: Sentence) => typeset(sentence.words.map((w) => w.text).join(' '));

function Words({ sentence, word }: { sentence: Sentence; word: number }) {
  // Split after typesetting, so that lines break where they did before.
  return written(sentence)
    .split(/([ \u00a0])/)
    .map((part, i) => {
      if (i % 2 === 1) return part;
      return (
        // biome-ignore lint/suspicious/noArrayIndexKey: the words of a sentence never change places
        <mark key={i} data-now={i / 2 === word || undefined}>
          {part}
        </mark>
      );
    });
}
