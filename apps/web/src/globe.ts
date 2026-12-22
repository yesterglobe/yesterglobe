import type { Locale } from '@atlas/chronology';
import { formatYear, fromCivil, toCivil } from '@atlas/chronology';
import { Atlas } from './engine/atlas.ts';
import { api } from './engine/data/api.ts';

/** The picture that is there first was taken with this view, see scripts/pictures.ts. */
const PICTURE = { center: [30, 26] as [number, number], year: 117, share: 0.865 };
/** From the camera to the ground, in heights of the window. MapLibre looks with 36.87 degrees. */
const DISTANCE = 1.5;

/** The globe on the start page of the site: the engine of the atlas without its interface. */
async function start(place: HTMLElement): Promise<void> {
  if (!document.createElement('canvas').getContext('webgl2')) return;
  const stage = document.createElement('div');
  stage.className = 'stage';
  place.append(stage);
  const locale: Locale = document.documentElement.lang === 'de' ? 'de' : 'en';
  const atlas = await Atlas.create(stage, await api.manifest(), locale);
  await until(atlas.ready);

  /** Puts the globe exactly where it is in the picture. */
  const fit = () => {
    const picture = place.querySelector('img')?.getBoundingClientRect();
    const box = stage.getBoundingClientRect();
    if (!picture || box.width === 0) return;
    const { lat } = atlas.map.getCenter();
    const distance = DISTANCE * box.height;
    const sine = Math.sin(Math.atan((picture.width * PICTURE.share) / 2 / distance));
    const radius = (sine * distance) / (1 - sine);
    const x = picture.left + picture.width / 2 - box.left;
    atlas.map.jumpTo({
      zoom: Math.log2((radius * 2 * Math.PI * Math.cos((lat * Math.PI) / 180)) / 512),
      padding: { top: 0, bottom: 0, left: Math.max(0, 2 * x - box.width), right: 0 },
    });
  };

  atlas.showcase(true);
  atlas.map.setLayoutProperty('label-sea', 'visibility', 'none');
  atlas.clock.seek(fromCivil(PICTURE.year));
  atlas.clock.play();
  atlas.map.jumpTo({ center: PICTURE.center });
  fit();
  new ResizeObserver(fit).observe(place);
  new IntersectionObserver(([entry]) => atlas.rest(!entry?.isIntersecting)).observe(place);

  const moment = document.getElementById('moment');
  const needle = document.getElementById('needle');
  const [from, to] = [Number(needle?.dataset.start), Number(needle?.dataset.end)];
  atlas.time.subscribe(() => {
    const now = atlas.time.get();
    if (moment) moment.textContent = formatYear(toCivil(now).year, locale);
    needle?.setAttribute('x', (((now - from) / (to - from)) * 1200).toFixed(1));
  });
  // The first pictures are still coloured in, so wait for a moment before the change.
  setTimeout(() => {
    place.dataset.live = '';
  }, 600);
}

function until(state: Atlas['ready']): Promise<void> {
  return new Promise((resolve) => {
    if (state.get()) return resolve();
    const stop = state.subscribe(() => {
      stop();
      resolve();
    });
  });
}

const place = document.getElementById('globe');
// Without the globe the picture stays, and nothing is missing.
if (place) start(place).catch((error) => console.warn(error));
