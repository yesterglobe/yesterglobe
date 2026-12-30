import { type Instant, type Locale, monthName, toCivil } from '@atlas/chronology';
import type { SceneFile } from '@atlas/format';
import { UNIT } from './map.ts';
import { escapeHtml } from './markdown.ts';
import { HEIGHT, Names, type QuarterView, sheetOf, WIDTH } from './quarter.ts';

/** A city after a fire, for pages: every day on which it burned has a colour of its own. */
export const FIRE_STYLE = `
.fire .water { fill: var(--map-sea, #cfdde6); fill-rule: evenodd; }
.fire .bridge { fill: none; stroke: var(--map-ink, #14212b); stroke-width: 34; opacity: 0.45; }
.fire .wall { fill: none; stroke: var(--map-ink, #14212b); stroke-width: 16; opacity: 0.5; }
.fire .burnt { fill: var(--day); }
.fire .place { fill: #fff; stroke: #14212b; stroke-width: 14; }
.fire text.key { text-anchor: start; }
`;

/** The same order as in the atlas, a little darker, because paper is bright. */
const DAYS = ['#efc23c', '#ee8b2b', '#d8431d', '#8c1c40', '#4f2160'];

/** Which ground had burned by a moment, and on which day. */
export function drawFire(
  { ground, fire, start, clock }: SceneFile,
  view: QuarterView,
  t: Instant,
  locale: Locale,
  label: string,
): string {
  const { metre, place, large, line, seen, shapes } = sheetOf(ground, view);
  const { origin, field, places } = fire ?? NOTHING;
  const [left, top] = place(origin);
  const until = (t - start) * 1440;
  const [first = 0] = places.map((p) => Math.floor(p.t - start));
  const dayOf = (minute: number) => Math.min(DAYS.length - 1, Math.floor(minute / 1440) - first);
  const burnt = field.minutes.map((minute) =>
    minute >= 0 && minute <= until ? dayOf(minute) : null,
  );

  // Neighbours that burned on the same day are one long rectangle.
  const areas = DAYS.map(() => '');
  const side = field.step * metre;
  for (let i = 0; i < burnt.length; ) {
    const day = burnt[i];
    let end = i + 1;
    while (end % field.columns !== 0 && burnt[end] === day) end++;
    if (day !== null && day !== undefined) {
      const column = i % field.columns;
      const x = left + (field.west + column * field.step) * metre;
      const y = top + (field.north + Math.floor(i / field.columns) * field.step) * metre;
      const [a, b] = large([x, y]);
      const [c, d] = large([x + (end - i) * side, y + side]);
      areas[day] += `M${a} ${b}H${c}V${d}H${a}z`;
    }
    i = end;
  }

  const lines = (what: string) =>
    ground.features
      .flatMap(({ properties, geometry }) =>
        properties.what === what && geometry.type === 'MultiLineString' ? geometry.coordinates : [],
      )
      .map((points) => line(points.map(place)))
      .join('');
  const days = DAYS.map((_, day) => day).filter((day) => areas[day]);
  const date = (day: number) => {
    const { month, day: number } = toCivil(start + first + day + (clock?.days ?? 0) + 0.5);
    return locale === 'de'
      ? `${number}. ${monthName(month, locale)}`
      : `${number} ${monthName(month, locale)}`;
  };
  const key = days.map((day, i) => {
    const y = HEIGHT - 20 - (days.length - 1 - i) * 21;
    return `<rect class="burnt" style="--day:${DAYS[day]}" x="180" y="${(y - 7) * UNIT}" width="140" height="140"/><text class="key" x="400" y="${y * UNIT}">${date(day)}</text>`;
  });
  const names = new Names();
  const known = places
    .filter(({ text }) => text)
    .map((p) => ({ name: p.name[locale] ?? p.name.en, at: place(p.at) }))
    .filter(({ at }) => seen(at, 12));
  const written = known.map(({ name, at: [x, y] }) => names.put(name, [x, y + 15], 0, 12.5, ''));
  return [
    `<svg class="map quarter fire" viewBox="0 0 ${WIDTH * UNIT} ${HEIGHT * UNIT}" width="${WIDTH}" height="${HEIGHT}" role="img" aria-label="${escapeHtml(label)}">`,
    `<rect class="road" width="${WIDTH * UNIT}" height="${HEIGHT * UNIT}"/>`,
    `<path class="water" d="${shapes('water')}"/>`,
    `<path class="garden" d="${shapes('garden')}"/>`,
    `<path class="block" d="${shapes('block')}"/>`,
    `<clipPath id="edge"><path d="${shapes('burnt')}"/></clipPath><g clip-path="url(#edge)">`,
    ...days.map((day) => `<path class="burnt" style="--day:${DAYS[day]}" d="${areas[day]}"/>`),
    '</g>',
    `<path class="block" d="${shapes('block')}"/>`,
    `<path class="bridge" d="${lines('bridge')}"/><path class="wall" d="${lines('city-wall')}"/>`,
    ...known.map(({ at }) => {
      const [x, y] = large(at);
      return `<circle class="place" cx="${x}" cy="${y}" r="42"/>`;
    }),
    `<g class="names" aria-hidden="true">${written.join('')}${key.join('')}</g>`,
    '</svg>',
  ].join('');
}

const NOTHING: Pick<NonNullable<SceneFile['fire']>, 'origin' | 'field' | 'places'> = {
  origin: [0, 0],
  field: { west: 0, north: 0, step: 1, columns: 1, minutes: [] },
  places: [],
};
