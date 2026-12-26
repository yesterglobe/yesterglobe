import type { Locale } from '@atlas/chronology';
import type { Scene } from '@atlas/format';
import { momentOf } from '../engine/crowd.ts';
import { useAtlas, useLocale, useValue } from './context.ts';
import { Icon } from './icons.tsx';

type Cut = NonNullable<NonNullable<Scene['outbreak']>['section']>;
type Part = Cut['parts'][number];

/** Units of the drawing for each metre, and metres that are left free around it. */
const SCALE = 50;
const MARGIN = { left: 0.9, top: 1.7, right: 1.5, bottom: 0.6 };

/** A cut through the ground at the well of an outbreak, with the way the dirty water took. */
export function Section() {
  const atlas = useAtlas();
  const { t, tr, locale } = useLocale();
  const file = useValue(atlas.outbreak);
  const { section: open } = useValue(atlas.sceneView);
  const now = useValue(atlas.time);
  const outbreak = file?.scene.outbreak;
  const cut = outbreak?.section;
  if (!open || !cut || !outbreak) return null;
  const unit = cut.unit === 'ft' ? 0.3048 : 1;
  const points = [...cut.parts, ...cut.measures].flatMap(({ from, to }) => [from, to]);
  const xs = points.map(([x]) => x * unit);
  const west = Math.min(...xs) - MARGIN.left;
  const east = Math.max(...xs) + MARGIN.right;
  const deep = Math.max(...points.map(([, y]) => y * unit)) + MARGIN.bottom;
  const at = ([x, y]: readonly [number, number]): [number, number] => [
    (x * unit - west) * SCALE,
    (y * unit + MARGIN.top) * SCALE,
  ];
  const [width, height] = [(east - west) * SCALE, (deep + MARGIN.top) * SCALE];
  const street = MARGIN.top * SCALE;
  const middle = at([0, 0])[0];
  const well = outbreak.wells.find(({ suspect }) => suspect);
  const shut = well?.closed !== undefined && now >= momentOf(well.closed.t);
  const leak = `M${cut.leak.map((p) => at(p).map(Math.round).join(' ')).join('L')}`;
  return (
    <figure className="section">
      <button
        type="button"
        className="icon"
        aria-label={t.close}
        onClick={() => atlas.show({ section: false })}
      >
        <Icon name="close" />
      </button>
      <svg viewBox={`0 0 ${Math.round(width)} ${Math.round(height)}`} role="img">
        <title>{t.outbreak.section}</title>
        <defs>
          <linearGradient id="earth" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#3a2f25" />
            <stop offset="0.45" stopColor="#2c241d" />
            <stop offset="1" stopColor="#1d1916" />
          </linearGradient>
          <pattern id="brick" width="14" height="10" patternUnits="userSpaceOnUse">
            <rect width="14" height="10" fill="#8a5b42" />
            <path d="M0 0H14M0 5H14M4 0V5M11 5V10" stroke="#4a2f22" strokeWidth="1" />
          </pattern>
          <pattern id="gravel" width="26" height="22" patternUnits="userSpaceOnUse">
            <circle cx="5" cy="6" r="1.6" fill="#6a5844" />
            <circle cx="17" cy="3" r="1.1" fill="#5b4b3a" />
            <circle cx="12" cy="15" r="1.9" fill="#66543f" />
            <circle cx="22" cy="17" r="1.2" fill="#57483a" />
          </pattern>
        </defs>
        <rect y={street} width={width} height={height - street} fill="url(#earth)" />
        <rect y={street} width={width} height={height - street} fill="url(#gravel)" opacity="0.7" />
        <path className="street" d={`M0 ${street}H${width}`} />
        {cut.parts.map((part) => (
          <Drawn key={part.what} part={part} from={at(part.from)} to={at(part.to)} unit={unit} />
        ))}
        <path className="leak" d={leak} />
        <path className="leak drops" d={leak} />
        <Pump x={middle} y={street} shut={shut} />
        {cut.measures.map(({ from, to }) => {
          const [a, b] = [at(from), at(to)];
          const metres = Math.hypot(to[0] - from[0], to[1] - from[1]) * unit;
          const upright = a[0] === b[0];
          const x = (a[0] + b[0]) / 2;
          const y = (a[1] + b[1]) / 2;
          return (
            <g key={`${from}`} className="measure">
              <path
                d={
                  upright
                    ? `M${a[0] - 5} ${a[1]}h10M${a[0]} ${a[1]}V${b[1]}M${b[0] - 5} ${b[1]}h10`
                    : `M${a[0]} ${a[1] - 5}v10M${a[0]} ${a[1]}H${b[0]}M${b[0]} ${b[1] - 5}v10`
                }
              />
              <text
                x={upright ? x + (x < middle ? -7 : 7) : x}
                y={upright ? y : y + 18}
                textAnchor={!upright ? 'middle' : x < middle ? 'end' : 'start'}
              >
                {length(metres, locale)}
              </text>
            </g>
          );
        })}
        {cut.parts.map(
          (part) =>
            part.name && (
              <Name key={part.what} part={part} from={at(part.from)} to={at(part.to)}>
                {tr(part.name)}
              </Name>
            ),
        )}
      </svg>
      {cut.note && <figcaption>{tr(cut.note)}</figcaption>}
    </figure>
  );
}

const length = (metres: number, locale: Locale) =>
  locale === 'de'
    ? `${metres.toLocaleString('de-DE', { maximumFractionDigits: 1 })} m`
    : `${metres.toLocaleString('en-GB', { maximumFractionDigits: 1 })} m`;

interface Corners {
  part: Part;
  from: [number, number];
  to: [number, number];
}

function Drawn({ part, from: [x, y], to: [r, b], unit }: Corners & { unit: number }) {
  const wall = (part.wall ?? 0) * unit * SCALE;
  const [w, h] = [r - x, b - y];
  if (part.what === 'water') return <Water x={x} y={y} w={w} h={h} />;
  if (part.what === 'cesspool')
    return <rect className="cesspool" x={x} y={y} width={w} height={h} rx="3" />;
  if (part.what === 'drain')
    return (
      <>
        <rect
          x={x - wall}
          y={y - wall}
          width={w + wall * 2}
          height={h + wall * 2}
          fill="url(#brick)"
        />
        <rect x={x} y={y} width={w} height={h} fill="#0d0b09" />
        <rect x={x} y={y + h * 0.55} width={w} height={h * 0.45} fill="#6d5a1c" />
      </>
    );
  // A round top on straight walls. Of a vault the outside was measured, of a well the inside.
  const vault = part.what === 'vault';
  const out = vault ? 0 : wall;
  const arch = (d: number) => {
    const [left, right, top] = [x - d, r + d, y - d];
    const bow = Math.min((right - left) / 2, vault ? h * 0.72 : h);
    const middle = (left + right) / 2;
    // Two quarters of an ellipse. K is how far their handles reach.
    const K = 0.5523;
    const [aside, up] = [(middle - left) * K, bow * K];
    return [
      `M${left} ${b}V${top + bow}`,
      `C${left} ${top + bow - up} ${middle - aside} ${top} ${middle} ${top}`,
      `S${right} ${top + bow - up} ${right} ${top + bow}`,
      `V${b}Z`,
    ].join('');
  };
  return (
    <>
      <path d={arch(out)} fill="url(#brick)" />
      <path d={arch(out - wall)} fill={vault ? '#120f0d' : '#0b0e12'} />
    </>
  );
}

function Water({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  return (
    <g className="water">
      <rect x={x} y={y} width={w} height={h} />
      <path d={`M${x} ${y}H${x + w}`} />
    </g>
  );
}

/** What the pump looked like nobody drew here, so it is only a sign. Its handle is not. */
function Pump({ x, y, shut }: { x: number; y: number; shut: boolean }) {
  return (
    <g className="pump">
      <path d={`M${x - 9} ${y}V${y - 58}q9-12 18 0V${y}Z`} />
      <path d={`M${x + 9} ${y - 38}h15v10`} className="spout" />
      {!shut && <path d={`M${x - 9} ${y - 48}q-24-4-26 32`} className="handle" />}
    </g>
  );
}

/** Long names take two lines. */
const linesOf = (name: string) => name.split(/ (?=unter|under|\()/);

function Name({ part, from: [x, y], to: [r, b], children }: Corners & { children: string }) {
  const middle = (x + r) / 2;
  if (part.what === 'drain' || part.what === 'cesspool') {
    const down = part.what === 'drain';
    return (
      <text x={r + (down ? 36 : 10)} y={down ? b + 22 : b - 40}>
        {linesOf(children).map((line, i) => (
          <tspan key={line} x={r + (down ? 36 : 10)} dy={i === 0 ? 0 : 17}>
            {line}
          </tspan>
        ))}
      </text>
    );
  }
  const top = part.what === 'vault' ? (y + b) / 2 - 4 : part.what === 'well' ? y + 110 : y + 36;
  const words = linesOf(children);
  return (
    <text x={middle} y={top} textAnchor="middle">
      {words.map((line, i) => (
        <tspan key={line} x={middle} dy={i === 0 ? 0 : 17}>
          {line}
        </tspan>
      ))}
    </text>
  );
}
