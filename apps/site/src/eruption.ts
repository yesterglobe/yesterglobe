import type { Instant, Locale } from '@atlas/chronology';
import type { SceneFile } from '@atlas/format';
import { type Point, UNIT } from './map.ts';
import { escapeHtml } from './markdown.ts';
import { HEIGHT, KEY, keyRow, namesBelow, type QuarterView, sheetOf, WIDTH } from './quarter.ts';
import { TEXT } from './text.ts';

/** A buried town, for pages: a dot for everybody who was found, where it was. */
export const ERUPTION_STYLE = `
.eruption .square { fill: var(--map-halo, #ffffffb0); }
.eruption .unknown { fill: url(#hatch); }
.eruption #hatch path { stroke: var(--map-ink, #14212b); stroke-width: 9; opacity: 0.3; }
.eruption .wall { fill: var(--map-ink, #14212b); opacity: 0.6; }
.eruption .found { stroke: var(--map-halo, #ffffffb0); stroke-width: 5; }
.eruption .found.pumice { fill: #6d6a63; }
.eruption .found.current { fill: var(--map-mark, #d43a1c); }
.eruption .found.unknown-layer { fill: #c79a3a; }
.eruption .place { fill: #fff; stroke: #14212b; stroke-width: 14; }
.eruption text.key { text-anchor: start; }
`;

const LAYERS = ['pumice', 'current', 'unknown'] as const;
const CLASS = { pumice: 'pumice', current: 'current', unknown: 'unknown-layer' };
/** Pixels from one dot to the next. */
const APART = 4.4;
/** Each dot turns by this angle from the one before, so that they fill a circle evenly. */
const TURN = Math.PI * (3 - Math.sqrt(5));

/** Without a view it shows the whole town. */
export function drawEruption(
  { ground, eruption, start }: SceneFile,
  view: QuarterView | null,
  t: Instant,
  locale: Locale,
  label: string,
): string {
  if (!eruption) return '';
  const { layers, currents, finds, places, origin } = eruption;
  const { place, large, seen, shapes } = sheetOf(ground, view ?? { centre: origin, reach: 0.82 });
  const minute = (t - start) * 1440;
  const over = Math.max(...layers.filter(({ what }) => what !== 'ash').map(({ to }) => to));
  const passes = currents.find(({ stopped }) => stopped === null)?.minute ?? over;
  const known = { pumice: over, current: passes, unknown: passes };

  const dots = LAYERS.map((layer) => {
    if (minute < known[layer]) return '';
    const at = finds
      .filter((find) => find.layer === layer)
      .flatMap((find) => {
        const [x, y] = place(find.at);
        return Array.from({ length: find.people }, (_, k): Point => {
          const away = APART * 0.62 * Math.sqrt(k);
          return [x + Math.cos(k * TURN) * away, y + Math.sin(k * TURN) * away];
        });
      })
      .filter((p) => seen(p))
      .map(large);
    return at
      .map(([x, y]) => `<circle class="found ${CLASS[layer]}" cx="${x}" cy="${y}" r="21"/>`)
      .join('');
  });
  const drawn = LAYERS.filter((_, i) => dots[i]);
  const meaning = drawn.map((layer) => TEXT[locale].found[layer]);
  const key = drawn.map((layer, i) => {
    const y = keyRow(i, drawn.length) * UNIT;
    return `<circle class="found ${CLASS[layer]}" cx="${(KEY - 11) * UNIT}" cy="${y}" r="46"/><text class="key" x="${KEY * UNIT}" y="${y}">${escapeHtml(meaning[i] ?? '')}</text>`;
  });
  const told = places
    .map(({ name, at }) => ({ name: name[locale] ?? name.en, at: place(at) }))
    .filter(({ at }) => seen(at, 12));
  return [
    `<svg class="map quarter eruption" viewBox="0 0 ${WIDTH * UNIT} ${HEIGHT * UNIT}" width="${WIDTH}" height="${HEIGHT}" role="img" aria-label="${escapeHtml(label)}">`,
    '<pattern id="hatch" width="70" height="70" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0V70"/></pattern>',
    `<rect class="road" width="${WIDTH * UNIT}" height="${HEIGHT * UNIT}"/>`,
    `<path class="block" d="${shapes('block')}"/>`,
    `<path class="square" d="${shapes('square')}"/>`,
    `<path class="unknown" d="${shapes('unexcavated')}"/>`,
    `<path class="wall" d="${shapes('city-wall')}"/>`,
    ...dots,
    ...told.map(({ at }) => {
      const [x, y] = large(at);
      return `<circle class="place" cx="${x}" cy="${y}" r="36"/>`;
    }),
    `<g class="names" aria-hidden="true">${namesBelow(told, meaning)}${key.join('')}</g>`,
    '</svg>',
  ].join('');
}
