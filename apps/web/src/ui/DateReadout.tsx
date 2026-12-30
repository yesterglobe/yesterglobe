import { formatYear, monthName, toCivil } from '@atlas/chronology';
import { useEffect, useRef, useState } from 'react';
import { spanOf } from '../engine/window.ts';
import { useAtlas, useLocale } from './context.ts';
import { travel } from './periods.ts';
import { CET, format, localTime, resolutionFor } from './time.ts';

const WEEKDAYS = {
  de: ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'],
  en: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
};

/**
 * The date as the centrepiece. Written straight into the page, because it changes every frame.
 * With `onType` a click on it lets you write another one in its place.
 */
export function DateReadout({ typing, onType }: { typing: boolean; onType?: Typing | undefined }) {
  return typing && onType ? <DateField onType={onType} /> : <Readout onType={onType} />;
}
type Typing = (typing: boolean) => void;

function Readout({ onType }: { onType: Typing | undefined }) {
  const atlas = useAtlas();
  const { locale, t, tr } = useLocale();
  const above = useRef<HTMLParagraphElement>(null);
  const main = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let last = '';
    return atlas.onFrame(({ now, span, speed }) => {
      const resolution = resolutionFor(span, speed);
      const zone = atlas.zone.get();
      const local = localTime(now, resolution, zone ?? CET);
      // The days of the week are the same in every calendar.
      const day0 = Math.floor(local - (zone?.days ?? 0));
      const civil = toCivil(local);
      const { year, month, day, hour, minute } = civil;
      // On an evening every minute counts, in a week they would only flicker.
      const coarse = span < 1.1 ? 1 : 5;
      let big = '';
      let small = '';
      const { lng, lat } = atlas.map.getCenter();
      const campaign = atlas.fronts.campaignDay(now, lng, lat);
      if (resolution === 'year') {
        big = formatYear(year, locale);
        small = atlas.eraName(locale);
      } else {
        const name = monthName(month, locale);
        const y = formatYear(year, locale);
        const weekday = WEEKDAYS[locale][(((day0 + 3) % 7) + 7) % 7] ?? '';
        big =
          resolution === 'month'
            ? `${name} ${y}`
            : locale === 'de'
              ? `${day}. ${name} ${y}`
              : `${day} ${name} ${y}`;
        if (resolution !== 'month') small = weekday;
        if (resolution === 'minute')
          small += `, ${String(hour).padStart(2, '0')}:${String(minute - (minute % coarse)).padStart(2, '0')} ${zone ? tr(zone.name) : t.zone}`;
        if (zone?.days && resolution !== 'month') small += ` · ${t.oldCalendar}`;
        if (campaign && resolution !== 'month') small += ` · ${t.day} ${campaign}`;
        if (resolution === 'month') small = atlas.eraName(locale);
      }
      const key = big + small;
      if (key === last || !main.current || !above.current) return;
      last = key;
      main.current.textContent = big;
      const box = main.current.parentElement;
      if (box)
        box.dataset.length = big.length > 19 ? 'longest' : big.length > 11 ? 'long' : 'short';
      above.current.textContent = small;
    });
  }, [atlas, locale, t, tr]);

  return (
    <div className="date" aria-hidden={onType ? undefined : true}>
      <p className="date-above" ref={above} aria-hidden="true" />
      {onType ? (
        <button
          type="button"
          className="date-main"
          title={t.typeDate}
          aria-label={t.typeDate}
          onClick={() => onType(true)}
        >
          <span ref={main} />
        </button>
      ) : (
        <p className="date-main">
          <span ref={main} />
        </p>
      )}
    </div>
  );
}

function DateField({ onType }: { onType: Typing }) {
  const atlas = useAtlas();
  const { locale, t } = useLocale();
  const field = useRef<HTMLInputElement>(null);
  const [wrong, setWrong] = useState(false);
  const [present] = useState(() => {
    const resolution = resolutionFor(Math.max(10, spanOf(atlas.window.get())), 0);
    return format(atlas.clock.now, resolution, locale, atlas.zone.get() ?? undefined);
  });
  useEffect(() => field.current?.select(), []);

  const { start, end } = atlas.manifest.extent;
  const range = t.dateWrong
    .replace('{from}', format(start + 1, 'year', locale))
    .replace('{to}', format(end - 1, 'year', locale));
  return (
    <form
      className="date"
      onSubmit={(event) => {
        event.preventDefault();
        if (travel(atlas, field.current?.value ?? '')) onType(false);
        else setWrong(true);
      }}
    >
      <label className="date-above" htmlFor="date" role={wrong ? 'alert' : undefined}>
        {wrong ? range : t.dateHint}
      </label>
      <input
        ref={field}
        id="date"
        className="date-main"
        type="text"
        autoComplete="off"
        spellCheck={false}
        enterKeyHint="go"
        aria-invalid={wrong}
        defaultValue={present}
        onChange={() => setWrong(false)}
        onBlur={() => onType(false)}
        onKeyDown={(event) => event.key === 'Escape' && onType(false)}
      />
    </form>
  );
}
