import type { RecordSummary } from '@atlas/format';
import { useEffect, useRef, useState } from 'react';
import { api } from '../engine/data/api.ts';
import { useAtlas, useLocale } from './context.ts';
import { Icon } from './icons.tsx';
import { format, parseMoment, when } from './time.ts';

interface Choice {
  key: string;
  icon: string;
  color: string;
  title: string;
  detail: string;
  go: () => void;
}

export function Search({ onClose }: { onClose: () => void }) {
  const atlas = useAtlas();
  const { t, tr, locale } = useLocale();
  const [text, setText] = useState('');
  const [found, setFound] = useState<RecordSummary[]>([]);
  const [searched, setSearched] = useState('');
  const [active, setActive] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  useEffect(() => {
    const query = text.trim();
    setActive(0);
    if (query.length < 2) {
      setFound([]);
      setSearched('');
      return;
    }
    const stop = new AbortController();
    const timer = setTimeout(() => {
      api.search(query, stop.signal).then(
        (records) => {
          setFound(records);
          setSearched(query);
        },
        () => {},
      );
    }, 120);
    return () => {
      stop.abort();
      clearTimeout(timer);
    };
  }, [text]);

  const choices: Choice[] = [];
  const moment = parseMoment(text);
  if (moment) {
    choices.push({
      key: 'moment',
      icon: 'right',
      color: 'var(--red)',
      title: `${t.goTo} ${format(moment.t, moment.resolution, locale)}`,
      detail: '',
      go: () => {
        const span = { year: 365 * 60, month: 365 * 2, day: 60, minute: 10 }[moment.resolution];
        atlas.clock.pause();
        atlas.focusTime(moment.t, span);
        atlas.clock.seek(moment.t + 0.5);
      },
    });
  }
  if (text.trim().length < 2) {
    for (const chapter of atlas.manifest.presentation.chapters) {
      choices.push({
        key: chapter.id,
        icon: 'flag',
        color: 'var(--ink-3)',
        title: tr(chapter.title),
        detail: '',
        go: () => atlas.openChapter(chapter.id),
      });
    }
  }
  for (const record of found) {
    const style = atlas.marks.styleOf(record.kind);
    choices.push({
      key: record.id,
      icon: style.glyph,
      color: style.color,
      title: tr(record.title),
      detail: when(record, 'year', locale),
      go: () => void atlas.visit(record.id),
    });
  }
  const choose = (choice: Choice | undefined) => {
    if (!choice) return;
    onClose();
    choice.go();
  };

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: Escape closes a modal dialog by itself.
    <dialog
      ref={dialog}
      className="search"
      onClose={onClose}
      onClick={(event) => event.target === dialog.current && onClose()}
      aria-label={t.search}
    >
      <div>
        <Icon name="search" size={22} />
        <input
          type="text"
          role="combobox"
          aria-expanded={choices.length > 0}
          aria-autocomplete="list"
          value={text}
          placeholder={t.searchHint}
          aria-label={t.searchHint}
          aria-controls="choices"
          aria-activedescendant={choices[active] ? `choice-${active}` : undefined}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') setActive(Math.min(choices.length - 1, active + 1));
            else if (event.key === 'ArrowUp') setActive(Math.max(0, active - 1));
            else if (event.key === 'Enter') choose(choices[active]);
            else return;
            event.preventDefault();
          }}
        />
      </div>
      <div id="choices" role="listbox" aria-label={t.search}>
        {choices.map((choice, i) => (
          // biome-ignore lint/a11y/useKeyWithClickEvents: the text field handles the keyboard.
          <div
            key={choice.key}
            id={`choice-${i}`}
            role="option"
            tabIndex={-1}
            aria-selected={i === active}
            onPointerMove={() => setActive(i)}
            onClick={() => choose(choice)}
          >
            <span style={{ color: choice.color }}>
              <Icon name={choice.icon} size={18} />
            </span>
            {choice.title}
            <small>{choice.detail}</small>
          </div>
        ))}
      </div>
      {searched === text.trim() && searched && choices.length === 0 && <p>{t.searchEmpty}</p>}
    </dialog>
  );
}
