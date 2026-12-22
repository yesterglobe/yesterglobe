import type { LayerName } from '../engine/atlas.ts';
import { useAtlas, useLocale, useValue } from './context.ts';
import { Icon } from './icons.tsx';

const LAYERS: { name: LayerName; icon: string }[] = [
  { name: 'territories', icon: 'states' },
  { name: 'marks', icon: 'spark' },
  { name: 'fronts', icon: 'front' },
  { name: 'movements', icon: 'arrow' },
  { name: 'weather', icon: 'cloud' },
];

export function Tools({ onAbout }: { onAbout: () => void }) {
  const atlas = useAtlas();
  const { t, locale } = useLocale();
  const layers = useValue(atlas.layers);
  const flat = useValue(atlas.flat);
  const { start, end } = useValue(atlas.window);
  const weatherHere =
    end - start < 365 * 40 && atlas.weatherPeriods.some((p) => p.start < end && p.end > start);
  return (
    <nav className="tools" aria-label={t.layers}>
      <div className="group">
        {LAYERS.map(({ name, icon }) => {
          const off = name === 'weather' && !weatherHere;
          return (
            <button
              key={name}
              type="button"
              className="icon"
              aria-pressed={layers[name] && !off}
              data-off={off || undefined}
              data-tip={off ? t.weatherOff : t[name]}
              aria-label={off ? t.weatherOff : t[name]}
              onClick={() => {
                const { now } = atlas.clock;
                const [weather] = atlas.weatherPeriods.sort(
                  (a, b) => Math.abs(a.start - now) - Math.abs(b.start - now),
                );
                if (off && weather) {
                  // Instead of a dead button: go where there is weather.
                  atlas.clock.pause();
                  atlas.focusTime((weather.start + weather.end) / 2, 60);
                  atlas.clock.seek(weather.start + 1);
                  atlas.setLayer('weather', true);
                } else atlas.setLayer(name, !layers[name]);
              }}
            >
              <Icon name={icon} />
            </button>
          );
        })}
      </div>
      <div className="group">
        <button
          type="button"
          className="icon"
          data-tip={flat ? t.showGlobe : t.showMap}
          aria-label={flat ? t.showGlobe : t.showMap}
          onClick={() => atlas.setFlat(!flat)}
        >
          <Icon name={flat ? 'globe' : 'map'} />
        </button>
        <button
          type="button"
          className="icon"
          data-tip={t.about}
          aria-label={t.about}
          onClick={onAbout}
        >
          <Icon name="info" />
        </button>
        <button
          type="button"
          className="icon lang"
          data-tip={t.language}
          aria-label={t.language}
          onClick={() => atlas.locale.set(locale === 'de' ? 'en' : 'de')}
        >
          {locale === 'de' ? 'EN' : 'DE'}
        </button>
      </div>
    </nav>
  );
}
