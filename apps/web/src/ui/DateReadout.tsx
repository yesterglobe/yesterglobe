import { formatYear, monthName, toCivil } from '@atlas/chronology';
import { useEffect, useRef } from 'react';
import { useAtlas, useLocale } from './context.ts';
import { resolutionFor, ZONE_MINUTES } from './time.ts';

const WEEKDAYS = {
  de: ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'],
  en: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
};

/** The date as the centrepiece. Written straight into the page, because it changes every frame. */
export function DateReadout() {
  const atlas = useAtlas();
  const { locale, t } = useLocale();
  const above = useRef<HTMLParagraphElement>(null);
  const main = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    let last = '';
    return atlas.onFrame(({ now, span, speed }) => {
      const resolution = resolutionFor(span, speed);
      const civil = toCivil(now + (resolution === 'minute' ? ZONE_MINUTES / 1440 : 0));
      const { year, month, day, hour, minute } = civil;
      let big = '';
      let small = '';
      const campaign = atlas.fronts.campaignDay(now);
      if (resolution === 'year') {
        big = formatYear(year, locale);
        small = atlas.eraName(locale);
      } else {
        const name = monthName(month, locale);
        const y = formatYear(year, locale);
        const weekday = WEEKDAYS[locale][(((Math.floor(now) + 3) % 7) + 7) % 7] ?? '';
        big =
          resolution === 'month'
            ? `${name} ${y}`
            : locale === 'de'
              ? `${day}. ${name} ${y}`
              : `${day} ${name} ${y}`;
        if (resolution !== 'month') small = weekday;
        if (resolution === 'minute')
          small += `, ${String(hour).padStart(2, '0')}:${String(minute - (minute % 5)).padStart(2, '0')}`;
        if (campaign && resolution !== 'month') small += ` · ${t.day} ${campaign}`;
        if (resolution === 'month') small = atlas.eraName(locale);
      }
      const key = big + small;
      if (key === last || !main.current || !above.current) return;
      last = key;
      main.current.textContent = big;
      main.current.dataset.length = big.length > 11 ? 'long' : 'short';
      above.current.textContent = small;
    });
  }, [atlas, locale, t]);

  return (
    <div className="date" aria-hidden="true">
      <p className="date-above" ref={above} />
      <p className="date-main" ref={main} />
    </div>
  );
}
