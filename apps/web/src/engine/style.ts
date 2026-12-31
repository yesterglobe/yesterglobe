import type { AssetInfo, Ground } from '@atlas/format';
import type {
  ColorSpecification,
  ExpressionSpecification,
  LayerSpecification,
  Map as MapLibre,
  StyleSpecification,
} from 'maplibre-gl';
import type { EraColor } from './eras.ts';

type Colors = Record<EraColor, string>;
const SANS = 'Archivo Variable';
const SERIF = 'Newsreader Variable';

/** Everything on the ground that stays the same while history happens on top of it. */
export function createStyle(
  assets: AssetInfo[],
  colors: Colors,
  origin: string,
): StyleSpecification {
  const url = (id: string) => {
    const asset = assets.find((a) => a.id === id);
    if (!asset) throw new Error(`The build has no asset "${id}"`);
    return origin + asset.url;
  };
  const shape = (id: string) => ({
    type: 'geojson' as const,
    data: url(id),
    tolerance: 0.3,
    buffer: 8,
  });
  const empty = {
    type: 'geojson' as const,
    promoteId: 'id',
    data: { type: 'FeatureCollection' as const, features: [] },
  };
  return {
    version: 8,
    projection: { type: 'globe' },
    transition: { duration: 0, delay: 0 },
    light: { anchor: 'viewport' },
    sources: {
      relief: {
        type: 'raster-dem',
        tiles: [`${origin}/v1/relief/{z}/{x}/{y}`],
        tileSize: 256,
        maxzoom: 10,
        encoding: 'terrarium',
      },
      'ocean-low': shape('basemap-ocean-low'),
      'ocean-high': shape('basemap-ocean-high'),
      'coast-low': shape('basemap-coast-low'),
      'coast-high': shape('basemap-coast-high'),
      lakes: shape('basemap-lakes'),
      'rivers-low': shape('basemap-rivers-low'),
      'rivers-high': shape('basemap-rivers-high'),
      seas: shape('basemap-seas'),
      ground: empty,
      gates: empty,
      landmarks: empty,
      states: empty,
      towns: empty,
      marks: empty,
      units: empty,
    },
    layers: layers(colors),
  };
}

const SPLIT = 4.4;
/** From here on only the ground of a scene is exact enough. */
const COARSE = 10.7;

/** Layers with names that step back where the interface has text of its own. */
export const NAMES = [
  'label-people',
  'label-state',
  'street-name',
  'landmark',
  'town',
  'unit',
  'gate',
  'mark',
];
const COVERED: ExpressionSpecification = ['boolean', ['feature-state', 'covered'], false];
const unlessCovered = (opacity: number): ExpressionSpecification => ['case', COVERED, 0, opacity];

function layers(c: Colors): LayerSpecification[] {
  return [
    { id: 'base', type: 'background', paint: { 'background-color': c.lowland } },
    {
      id: 'relief-land',
      type: 'color-relief',
      source: 'relief',
      paint: { 'color-relief-color': landRamp(c), 'color-relief-opacity': 1 },
    },
    {
      id: 'shade-land',
      type: 'hillshade',
      source: 'relief',
      paint: {
        'hillshade-method': 'igor',
        'hillshade-illumination-direction': 320,
        'hillshade-illumination-anchor': 'map',
        'hillshade-exaggeration': ['interpolate', ['linear'], ['zoom'], 0, 0.75, 5, 0.6, 9, 0.45],
        'hillshade-shadow-color': 'rgba(4, 6, 10, 0.95)',
        'hillshade-highlight-color': 'rgba(255, 240, 214, 0.42)',
      },
    },
    {
      id: 'ocean-low',
      type: 'fill',
      source: 'ocean-low',
      maxzoom: SPLIT,
      paint: { 'fill-color': c.shelf, 'fill-antialias': false },
    },
    {
      id: 'ocean-high',
      type: 'fill',
      source: 'ocean-high',
      minzoom: SPLIT,
      paint: { 'fill-color': c.shelf, 'fill-antialias': false },
    },
    {
      id: 'relief-sea',
      type: 'color-relief',
      source: 'relief',
      paint: { 'color-relief-color': seaRamp(c) },
    },
    {
      id: 'lake',
      type: 'fill',
      source: 'lakes',
      maxzoom: COARSE,
      paint: { 'fill-color': c.shelf },
    },
    {
      id: 'river',
      type: 'line',
      source: 'rivers-low',
      maxzoom: SPLIT,
      minzoom: 2.2,
      paint: {
        'line-color': c.river,
        'line-width': 0.7,
        'line-opacity': ['interpolate', ['linear'], ['zoom'], 2.2, 0, 3.4, 0.6],
      },
    },
    {
      id: 'river-high',
      type: 'line',
      source: 'rivers-high',
      minzoom: SPLIT,
      maxzoom: COARSE,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': c.river,
        'line-opacity': 0.85,
        'line-width': [
          'interpolate',
          ['linear'],
          ['zoom'],
          4,
          ['case', ['<', ['get', 'rank'], 5], 1.1, 0.5],
          9,
          ['case', ['<', ['get', 'rank'], 5], 3.4, 1.8],
        ],
      },
    },
    {
      id: 'coast-low',
      type: 'line',
      source: 'coast-low',
      maxzoom: SPLIT,
      paint: { 'line-color': c.coast, 'line-width': 0.7, 'line-opacity': 0.55 },
    },
    {
      id: 'coast-high',
      type: 'line',
      source: 'coast-high',
      minzoom: SPLIT,
      paint: { 'line-color': c.coast, 'line-width': 0.9, 'line-opacity': 0.6 },
    },
    ...ground(c),
    {
      id: 'label-sea',
      type: 'symbol',
      source: 'seas',
      filter: ['<=', ['get', 'rank'], ['+', ['zoom'], -0.4]],
      layout: {
        'text-field': ['get', 'de'],
        'text-font': [`${SERIF} Italic`, SERIF],
        'text-size': [
          'interpolate',
          ['linear'],
          ['zoom'],
          1,
          ['case', ['==', ['get', 'rank'], 0], 14, 11],
          6,
          17,
        ],
        'text-letter-spacing': 0.14,
        'text-max-width': 7,
      },
      paint: { 'text-color': c.river, 'text-halo-width': 0, 'text-opacity': 0.9 },
    },
    {
      // Lower case and leaning, as maps write what is not a state. States go first where both want a place.
      id: 'label-people',
      type: 'symbol',
      source: 'states',
      filter: ['all', ['get', 'people'], ['<=', ['get', 'from'], ['zoom']]],
      layout: {
        'text-field': ['get', 'name'],
        'text-font': [`${SANS} Medium Italic`, SANS],
        'text-size': stateSize(),
        'text-letter-spacing': ['get', 'spacing'],
        'text-max-width': 9,
        'text-line-height': 1.15,
        'text-padding': 6,
        // The large name of a state may stand in the middle of the land. Then it steps aside.
        // On a small island it would hide the land itself.
        'text-variable-anchor-offset': [
          'case',
          ['get', 'below'],
          ['literal', ['top', [0, 0.45], 'right', [-0.8, 0], 'left', [0.8, 0]]],
          [
            'literal',
            [
              ...['center', [0, 0], 'top', [0, 0.8], 'bottom', [0, -0.8]],
              ...['right', [-0.8, 0], 'left', [0.8, 0]],
            ],
          ],
        ],
        'text-justify': 'auto',
        'symbol-sort-key': ['get', 'order'],
      },
      paint: {
        'text-color': c.ink,
        'text-opacity': stateOpacity(),
        'text-halo-color': 'rgba(8, 11, 15, 0.7)',
        'text-halo-width': 1.5,
        'text-halo-blur': 1,
      },
    },
    {
      id: 'label-state',
      type: 'symbol',
      source: 'states',
      // Filters only see whole zoom levels, so `from` lets in what may appear before the next one.
      filter: [
        'all',
        ['!', ['get', 'people']],
        ['<=', ['get', 'from'], ['zoom']],
        ['>', ['get', 'until'], ['zoom']],
      ],
      layout: {
        'text-field': ['get', 'name'],
        'text-font': [`${SANS} SemiBold`, SANS],
        'text-transform': 'uppercase',
        'text-size': stateSize(),
        'text-letter-spacing': ['get', 'spacing'],
        'text-max-width': 8,
        'text-line-height': 1.15,
        'text-padding': 4,
        'text-anchor': ['case', ['get', 'below'], 'top', 'center'],
        'text-offset': ['case', ['get', 'below'], ['literal', [0, 0.45]], ['literal', [0, 0]]],
        'symbol-sort-key': ['get', 'order'],
      },
      paint: {
        'text-color': c.ink,
        'text-opacity': stateOpacity(),
        'text-halo-color': 'rgba(8, 11, 15, 0.55)',
        'text-halo-width': 1.4,
        'text-halo-blur': 1.2,
      },
    },
    {
      id: 'street-name',
      type: 'symbol',
      source: 'ground',
      minzoom: 15,
      filter: ['all', ['==', ['get', 'what'], 'street'], ['has', 'name']],
      layout: {
        'symbol-placement': 'line',
        'symbol-spacing': 420,
        'text-field': ['get', 'name'],
        'text-font': [`${SANS} Medium`, SANS],
        'text-size': ['interpolate', ['linear'], ['zoom'], 15, 9.5, 17.5, 13],
        'text-letter-spacing': 0.04,
        'text-max-angle': 28,
        'text-pitch-alignment': 'viewport',
        'symbol-sort-key': ['-', ['coalesce', ['get', 'width'], 0]],
      },
      paint: {
        'text-color': 'rgba(214, 219, 224, 0.92)',
        'text-opacity': ['interpolate', ['linear'], ['zoom'], 15, 0, 15.6, unlessCovered(0.8)],
        'text-halo-color': 'rgba(8, 11, 15, 0.8)',
        'text-halo-width': 1.2,
      },
    },
    {
      id: 'landmark',
      type: 'symbol',
      source: 'landmarks',
      minzoom: 7.9,
      layout: {
        // Only what belongs to a view from far away has a name there.
        'text-field': [
          'step',
          ['zoom'],
          ['case', ['==', ['get', 'tone'], 'far'], ['get', 'name'], ''],
          11,
          ['get', 'name'],
        ],
        'text-font': [`${SERIF} Italic`, SERIF],
        'text-size': [
          'interpolate',
          ['linear'],
          ['zoom'],
          11,
          ['case', ['==', ['get', 'tone'], 'far'], 15, 11.5],
          14,
          15,
        ],
        'text-max-width': 8,
        'text-padding': 3,
        // The name of a place with a ring stands beside it.
        'text-variable-anchor-offset': [
          'case',
          ['==', ['get', 'above'], true],
          ['literal', ['bottom', [0, -0.8], 'left', [0.9, 0], 'right', [-0.9, 0], 'top', [0, 0.8]]],
          ['in', ['get', 'tone'], ['literal', ['ring', 'far']]],
          ['literal', ['top', [0, 0.8], 'bottom', [0, -0.8], 'left', [0.9, 0], 'right', [-0.9, 0]]],
          [
            'literal',
            [
              ...['center', [0, 0], 'top', [0, 0.9], 'bottom', [0, -0.9]],
              ...['left', [0.9, 0], 'right', [-0.9, 0]],
            ],
          ],
        ],
      },
      paint: {
        'text-color': placeInk(c),
        'text-opacity': unlessCovered(0.9),
        'text-halo-color': 'rgba(8, 11, 15, 0.85)',
        'text-halo-width': 1.5,
      },
    },
    {
      id: 'town-dot',
      type: 'circle',
      source: 'towns',
      minzoom: 4.6,
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 4.6, 1.6, 8, 3.6],
        'circle-color': ['get', 'color'],
        'circle-stroke-color': 'rgba(10, 12, 16, 0.9)',
        'circle-stroke-width': 1,
      },
    },
    {
      id: 'town',
      type: 'symbol',
      source: 'towns',
      minzoom: 5.2,
      layout: {
        'text-field': ['get', 'name'],
        'text-font': [`${SANS} Medium`, SANS],
        'text-size': ['interpolate', ['linear'], ['zoom'], 5.2, 10.5, 8, 13.5],
        'text-variable-anchor': ['left', 'right', 'top', 'bottom'],
        'text-radial-offset': 0.55,
        'text-justify': 'auto',
        'text-padding': 3,
      },
      paint: {
        'text-color': c.ink,
        'text-opacity': unlessCovered(0.82),
        'text-halo-color': 'rgba(8, 11, 15, 0.8)',
        'text-halo-width': 1.2,
      },
    },
    {
      id: 'unit',
      type: 'symbol',
      source: 'units',
      minzoom: 3.6,
      layout: {
        'text-field': ['get', 'name'],
        'text-font': [`${SANS} Bold`, SANS],
        'text-size': ['interpolate', ['linear'], ['zoom'], 3.6, 10, 7, 13],
        'text-anchor': 'bottom',
        'text-offset': [0, -1.3],
        'text-allow-overlap': false,
        'text-letter-spacing': 0.02,
      },
      paint: {
        'text-color': ['get', 'color'],
        'text-opacity': unlessCovered(1),
        'text-halo-color': 'rgba(8, 11, 15, 0.92)',
        'text-halo-width': 1.6,
      },
    },
    {
      id: 'gate',
      type: 'symbol',
      source: 'gates',
      minzoom: 10.6,
      layout: {
        'text-field': [
          'format',
          ['get', 'name'],
          {},
          ['case', ['==', ['get', 'clock'], ''], '', ['concat', '\n', ['get', 'clock']]],
          { 'font-scale': 1.15 },
        ],
        'text-font': [`${SANS} SemiBold`, SANS],
        'text-size': ['interpolate', ['linear'], ['zoom'], 10.6, 10.5, 14, 14],
        'text-variable-anchor': ['left', 'right', 'top', 'bottom'],
        'text-radial-offset': 1.1,
        'text-justify': 'auto',
        'text-max-width': 12,
        'text-line-height': 1.2,
        'text-padding': 2,
        'symbol-sort-key': ['match', ['get', 'state'], 'open', 0, 'checked', 1, 2],
      },
      paint: {
        'text-color': [
          'match',
          ['get', 'state'],
          'open',
          '#ffe2b0',
          'checked',
          '#f2b56b',
          'rgba(233, 235, 230, 0.75)',
        ],
        'text-opacity': unlessCovered(1),
        'text-halo-color': 'rgba(8, 11, 15, 0.92)',
        'text-halo-width': 1.7,
        'text-halo-blur': 0.6,
      },
    },
    {
      id: 'mark',
      type: 'symbol',
      source: 'marks',
      layout: {
        'text-field': ['get', 'name'],
        'text-font': [`${SANS} SemiBold`, SANS],
        'text-size': ['interpolate', ['linear'], ['get', 'salience'], 1, 11, 5, 14],
        'text-variable-anchor': ['left', 'right', 'top', 'bottom'],
        'text-radial-offset': 0.95,
        'text-justify': 'auto',
        'text-max-width': 12,
        'text-line-height': 1.15,
        'text-padding': 2,
        'symbol-sort-key': ['-', ['get', 'weight']],
      },
      paint: {
        'text-color': '#fffaf0',
        'text-opacity': unlessCovered(1),
        'text-halo-color': 'rgba(8, 11, 15, 0.9)',
        'text-halo-width': 1.8,
        'text-halo-blur': 1,
      },
    },
    // Invisible, but the topmost layer is placed first: every name keeps clear of every mark.
    {
      id: 'mark-room',
      type: 'symbol',
      source: 'marks',
      layout: { 'icon-image': 'room', 'icon-allow-overlap': true, 'icon-padding': 0 },
    },
  ];
}

/** Wells and clues of an outbreak have the colours of what is drawn there. */
function placeInk(c: Colors): ExpressionSpecification {
  return ['match', ['get', 'tone'], 'well', '#8fd9ff', ['clue', 'ring'], '#ffe2b0', c.ink];
}

/** Streets, water and walls of a scene. Invisible until there is one, see `paintGround`. */
function ground(c: Colors): LayerSpecification[] {
  const only = (what: Ground['what']): ExpressionSpecification => ['==', ['get', 'what'], what];
  const width = (thin: number, wide: number): ExpressionSpecification => [
    'interpolate',
    ['exponential', 1.6],
    ['zoom'],
    10,
    thin,
    15,
    wide,
  ];
  const round = { 'line-cap': 'round', 'line-join': 'round' } as const;
  return [
    {
      id: 'night',
      type: 'background',
      paint: { 'background-color': '#04070f', 'background-opacity': 0 },
    },
    {
      id: 'ground-water',
      type: 'fill',
      source: 'ground',
      filter: only('water'),
      paint: { 'fill-color': c.shelf, 'fill-opacity': 0 },
    },
    {
      id: 'ground-street-glow',
      type: 'line',
      source: 'ground',
      filter: only('street'),
      layout: round,
      paint: {
        'line-color': '#e9b77a',
        'line-width': width(3, 26),
        'line-blur': width(3, 24),
        'line-opacity': 0,
      },
    },
    {
      id: 'ground-street',
      type: 'line',
      source: 'ground',
      filter: only('street'),
      layout: round,
      paint: { 'line-color': '#f0d2a4', 'line-width': width(0.4, 3), 'line-opacity': 0 },
    },
    {
      id: 'ground-strip',
      type: 'fill',
      source: 'ground',
      filter: only('strip'),
      paint: { 'fill-color': '#0b0d10', 'fill-opacity': 0 },
    },
    {
      id: 'ground-inner-wall',
      type: 'line',
      source: 'ground',
      filter: only('inner-wall'),
      layout: round,
      paint: { 'line-color': '#b9bdba', 'line-width': width(0.5, 2.4), 'line-opacity': 0 },
    },
  ];
}

/** How strong each part of the ground is once it is there and close enough to be told apart. */
type Opacity = 'fill-opacity' | 'line-opacity';
const GROUND_PAINT: [string, Ground['what'], Opacity, strength: number][] = [
  ['ground-water', 'water', 'fill-opacity', 0.92],
  ['ground-street-glow', 'street', 'line-opacity', 0.2],
  ['ground-street', 'street', 'line-opacity', 0.42],
  ['ground-strip', 'strip', 'fill-opacity', 0.62],
  ['ground-inner-wall', 'inner-wall', 'line-opacity', 0.7],
];

/** Near a scene the map knows day and night. At night the lamps in the streets are on. */
export function paintGround(
  map: MapLibre,
  shown: Partial<Record<Ground['what'], number>>,
  dark: number,
): void {
  const near = (full: number): ExpressionSpecification => [
    'interpolate',
    ['linear'],
    ['zoom'],
    9.8,
    0,
    11,
    full,
  ];
  map.setPaintProperty('night', 'background-opacity', near(0.54 * dark));
  for (const [layer, what, property, strength] of GROUND_PAINT) {
    const lamps = what === 'street' ? 0.45 + 0.55 * dark : 1;
    map.setPaintProperty(layer, property, near(strength * (shown[what] ?? 0) * lamps));
  }
}

/** `s` is the size at zoom 0; it doubles with every level, like the ground does. */
function stateSize(): ExpressionSpecification {
  const stops = Array.from({ length: 12 }, (_, z) => [
    z,
    ['max', 9, ['min', ['get', 'cap'], ['*', ['get', 's'], 2 ** z]]],
  ]);
  return [
    'interpolate',
    ['exponential', 2],
    ['zoom'],
    ...stops.flat(),
  ] as unknown as ExpressionSpecification;
}

/** Fades a name in once the territory is large enough on screen to carry it. */
function stateOpacity(): ExpressionSpecification {
  const stops = Array.from({ length: 45 }, (_, i) => i / 4).map((z) => [
    z,
    ['case', COVERED, 0, ['<=', ['get', 'min'], z], 0.88, 0],
  ]);
  return [
    'interpolate',
    ['linear'],
    ['zoom'],
    ...stops.flat(),
  ] as unknown as ExpressionSpecification;
}

function landRamp(c: Colors): ExpressionSpecification {
  return [
    'interpolate',
    ['linear'],
    ['elevation'],
    -400,
    c.lowland,
    80,
    c.lowland,
    700,
    c.upland,
    2200,
    mixCss(c.upland, c.summit, 0.45),
    4800,
    c.summit,
  ] as unknown as ExpressionSpecification;
}

/** Transparent near the surface, so that low-lying land keeps the colour of land. */
function seaRamp(c: Colors): ExpressionSpecification {
  return [
    'interpolate',
    ['linear'],
    ['elevation'],
    -9000,
    c.abyss,
    -5200,
    c.abyss,
    -2600,
    c.ocean,
    -500,
    c.ocean,
    -90,
    clear(c.ocean),
    0,
    clear(c.ocean),
  ] as unknown as ExpressionSpecification;
}

const clear = (hex: string): ColorSpecification => `${hex}00`;
function mixCss(a: string, b: string, t: number): string {
  const n = (hex: string, i: number) => Number.parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  return `rgb(${[0, 1, 2].map((i) => Math.round(n(a, i) + (n(b, i) - n(a, i)) * t)).join(',')})`;
}

export function paintEra(map: MapLibre, c: Colors): void {
  map.setPaintProperty('base', 'background-color', c.lowland);
  map.setPaintProperty('relief-land', 'color-relief-color', landRamp(c));
  map.setPaintProperty('relief-sea', 'color-relief-color', seaRamp(c));
  for (const id of ['ocean-low', 'ocean-high', 'lake', 'ground-water'])
    map.setPaintProperty(id, 'fill-color', c.shelf);
  for (const id of ['river', 'river-high']) map.setPaintProperty(id, 'line-color', c.river);
  for (const id of ['coast-low', 'coast-high']) map.setPaintProperty(id, 'line-color', c.coast);
  map.setPaintProperty('label-sea', 'text-color', mixCss(c.river, c.coast, 0.45));
  map.setPaintProperty('landmark', 'text-color', placeInk(c));
  for (const id of ['label-people', 'label-state', 'town'])
    map.setPaintProperty(id, 'text-color', c.ink);
}
