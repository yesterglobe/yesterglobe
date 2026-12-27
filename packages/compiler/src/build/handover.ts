import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { type Instant, parseDate } from '@atlas/chronology';
import { z } from 'zod';
import { bounds, insideOf, overlap, type Polygon, pointsIn } from '../geo/rings.ts';
import type { TerritoryRow } from './territories.ts';

/**
 * The day on which land went from one state to another, most often from an empire to a new
 * state. A source that knows only years is months late here. Sometimes it is years early,
 * because a colony that rules itself looks like a state. One picture of an empire holds dozens
 * of colonies, so a day for the picture as a whole would move all of them.
 */
const Handovers = z.array(
  z.object({
    of: z.string().describe('Who held the land before, by the name in the source.'),
    to: z.string().describe('Who holds it from that day, by the name in the source.'),
    from: z.string(),
    because: z.string(),
    source: z.url(),
  }),
);
export type Handovers = z.infer<typeof Handovers>;

export async function readHandovers(folder: string): Promise<Handovers> {
  const file = path.join(folder, 'handovers.json');
  return existsSync(file) ? Handovers.parse(JSON.parse(await readFile(file, 'utf8'))) : [];
}

/** Before names are translated: `of` and `to` are names in the source. */
export function handOver(rows: TerritoryRow[], handovers: Handovers): TerritoryRow[] {
  return handovers.reduce((all, { of, to, from }) => {
    const day = parseDate(from).earliest;
    const heirs = all.filter((r) => r.name.en === to).sort((a, b) => a.from - b.from);
    const land = heirs.find((r) => r.to > day)?.polygons ?? [];
    const before = all.filter((r) => r.name.en === of).sort((a, b) => a.from - b.from);
    // How the old owner drew it last. The two pictures need not agree in every bay.
    const last = before.findLast((r) => r.polygons.some((p) => liesIn(p, land)));
    const pieces = last?.polygons.filter((p) => liesIn(p, land)) ?? [];
    if (!last || pieces.length === 0)
      throw new Error(`${of} never held land of ${to}, so none can change hands on ${from}`);

    const holds = (row: TerritoryRow) => pieces.some((p) => liesIn(p, row.polygons));
    const first = heirs.find((r) => r.to > day && holds(r));
    return all.flatMap((row): TerritoryRow[] => {
      if (row.name.en === to && holds(row)) {
        if (row === first) return [{ ...row, from: day }];
        return row.to > day ? [row] : [];
      }
      if (row.name.en !== of) return [row];
      const others = row.polygons.filter((p) => !liesIn(p, land));
      return cut(row, [last.from, day]).map((part) => {
        if (part.from >= day) return { ...part, polygons: others };
        return part.from >= last.from ? { ...part, polygons: [...others, ...pieces] } : part;
      });
    });
  }, rows);
}

function cut(row: TerritoryRow, days: Instant[]): TerritoryRow[] {
  const inside = days.filter((day) => day > row.from && day < row.to);
  const starts = [row.from, ...inside];
  return starts.map((from, i) => ({ ...row, from, to: starts[i + 1] ?? row.to }));
}

/** Most of the piece, because no two pictures of a coast are the same. */
function liesIn(piece: Polygon, land: Polygon[]): boolean {
  const box = bounds(piece[0] ?? []);
  const near = land.filter((polygon) => overlap(bounds(polygon[0] ?? []), box));
  if (near.length === 0) return false;
  const points = pointsIn(piece);
  const holders = near.map(insideOf);
  return points.filter((p) => holders.some((holds) => holds(p))).length > points.length / 2;
}
