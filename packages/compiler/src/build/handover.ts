import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { type Instant, parseDate } from '@atlas/chronology';
import type { LonLat } from '@atlas/format';
import polylabel from 'polylabel';
import { z } from 'zod';
import { bounds, insideOf, overlap, type Polygon, pointsIn, ringArea } from '../geo/rings.ts';
import type { TerritoryRow } from './territories.ts';
import { without } from './union.ts';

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

/** Before names are translated: `of` and `to` are names in the source, or those of `renamed.json`. */
export function handOver(rows: TerritoryRow[], handovers: Handovers): TerritoryRow[] {
  return handovers.reduce((all, { of, to, from }) => {
    const day = parseDate(from).earliest;
    const heirs = all.filter((r) => r.name.en === to).sort((a, b) => a.from - b.from);
    const land = heirs.find((r) => r.to > day)?.polygons ?? [];
    const before = all.filter((r) => r.name.en === of).sort((a, b) => a.from - b.from);
    // How the old owner was drawn with it last. The two pictures need not agree in every bay, and
    // where both states stand side by side already, it is only a border that is drawn twice.
    const held = (r: TerritoryRow) => r.polygons.some((p) => given(p, land).length > 0);
    const alone = (r: TerritoryRow) => !heirs.some((h) => h.from <= r.from && h.to > r.from);
    const last = before.findLast((r) => alone(r) && held(r)) ?? before.findLast(held);
    const pieces = last?.polygons.flatMap((p) => given(p, land)) ?? [];
    if (!last)
      throw new Error(`${of} never held land of ${to}, so none can change hands on ${from}`);
    if (Math.max(...before.map((r) => r.to)) < day)
      throw new Error(`${of} is gone before ${from}, so it cannot hold land of ${to} until then`);

    const holds = (row: TerritoryRow) => pieces.some((p) => liesIn(p, row.polygons));
    const first = heirs.find((r) => r.to > day && holds(r));
    // Sudan was British again after the Mahdi.
    const end = Math.max(...heirs.map((r) => r.to));
    return all.flatMap((row): TerritoryRow[] => {
      if (row.name.en === to && holds(row)) {
        if (row === first) return [{ ...row, from: day }];
        return row.to > day ? [row] : [];
      }
      if (row.name.en !== of) return [row];
      if (row.to <= Math.min(last.to, day) || row.from >= end) return [row];
      const others = row.polygons.flatMap((p) => kept(p, land));
      // An empire can have two pictures for the same time. One of them keeps the land.
      const keeper = before.find((r) => r.from < row.to && r.to > Math.max(row.from, last.to));
      return cut(row, [last.to, day, end])
        .map((part) => {
          if (part.from >= end) return part;
          if (part.from >= day) return { ...part, polygons: others };
          if (part.from < last.to) return part;
          return { ...part, polygons: row === keeper ? [...others, ...pieces] : others };
        })
        .filter((part) => part.polygons.length > 0);
    });
  }, rows);
}

/** What leaves with the land: the whole polygon, or the part of it where the new border runs through. */
function given(polygon: Polygon, land: Polygon[]): Polygon[] {
  const rest = kept(polygon, land);
  if (rest.length === 0) return [polygon];
  return rest[0] === polygon ? [] : without(polygon, rest, sliver(land), middle);
}

function kept(polygon: Polygon, land: Polygon[]): Polygon[] {
  if (!reaches(polygon, land)) return liesIn(polygon, land) ? [] : [polygon];
  return without(polygon, land, sliver(land), middle);
}

const sliver = (land: Polygon[]) =>
  land.reduce((sum, p) => sum + Math.abs(ringArea(p[0] ?? [])), 0) / 100;
const middle = (polygon: Polygon) => polylabel(polygon as number[][][], 20) as LonLat;

/** Whether a piece of the land is part of a larger polygon. Neighbours overlap a little too. */
function reaches(polygon: Polygon, land: Polygon[]): boolean {
  const box = bounds(polygon[0] ?? []);
  const holds = insideOf(polygon);
  return land.some((piece) => {
    if (!overlap(bounds(piece[0] ?? []), box)) return false;
    const points = pointsIn(piece);
    return points.filter(holds).length > points.length / 20;
  });
}

function cut(row: TerritoryRow, days: Instant[]): TerritoryRow[] {
  const inside = days.filter((day) => day > row.from && day < row.to).sort((a, b) => a - b);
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
