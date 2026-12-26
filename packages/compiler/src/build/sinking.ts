import { parseSpan } from '@atlas/chronology';
import { Sinking, type SinkingFile } from '@atlas/format';
import type { LoadedRecord } from '../load.ts';

const DAY = 86_400;
const NOON = DAY / 2;
const METRES: Record<string, number> = { ft: 0.3048, m: 1 };
/** Metres per second. */
const KNOT = 1852 / 3600;

export const metres = (quantity: string): number => {
  const [number, unit = ''] = quantity.split(' ');
  return Number(number) * (METRES[unit] ?? Number.NaN);
};

/** Seconds since the midnight before it began. After midnight the clocks on board start again. */
export function onBoard(time: string, from: string): number {
  const [h = 0, m = 0, s = 0] = time.split(':').map(Number);
  const [first = 0] = from.split(':').map(Number);
  const seconds = h * 3600 + m * 60 + s;
  return first * 3600 >= NOON && seconds < NOON ? seconds + DAY : seconds;
}

/** "-02:58" in minutes. */
export function minutesOf(zone: string): number {
  const [h = 0, m = 0] = zone.slice(1).split(':').map(Number);
  return (h * 60 + m) * (zone.startsWith('-') ? -1 : 1);
}

/** Turns units and clock times into metres and seconds, so that the browser only has to draw. */
export function buildSinking({ record }: Pick<LoadedRecord, 'record'>): SinkingFile {
  const s = Sinking.parse(record.components['x-sinking']);
  const begin = onBoard(s.from, s.from);
  const sec = (time: string) => onBoard(time, s.from) - begin;
  const minutes = minutesOf(s.clock.zone);
  const { start, end } = parseSpan(s.time);
  const { year, month, day } = start.civil;
  const midnight = Date.UTC(year, month - 1, day) / (DAY * 1000);
  const zero = midnight + begin / DAY - minutes / 1440;
  const last = end?.latest ?? start.latest;
  const lies = (list: Sinking['attitude']) =>
    list.map(({ t, trim, list: heel, sunk }) => ({
      t: sec(t),
      trim,
      list: heel,
      sunk: sunk ? metres(sunk) : 0,
    }));
  const { rockets, broken, rescue, steam } = s;
  return {
    record: record.id,
    start: start.earliest,
    end: last,
    zero,
    length: Math.round((last - zero) * DAY),
    clock: { minutes, name: s.clock.name },
    at: s.at,
    ship: {
      name: s.ship.name,
      form: s.ship.form,
      length: metres(s.ship.length),
      breadth: metres(s.ship.breadth),
      draught: metres(s.ship.draught),
      pivot: metres(s.ship.pivot),
    },
    course: s.course.map(({ t, heading, speed }) => ({
      t: sec(t),
      heading,
      speed: Number(speed.split(' ')[0]) * KNOT,
    })),
    iceberg: {
      t: sec(s.iceberg.t),
      side: s.iceberg.side,
      at: metres(s.iceberg.at),
      high: metres(s.iceberg.high),
    },
    attitude: lies(s.attitude),
    broken: broken
      ? {
          t: sec(broken.t),
          at: metres(broken.at),
          bow: lies(broken.bow),
          stern: lies(broken.stern),
        }
      : null,
    funnels: s.funnels.map(({ funnel, falls }) => ({ funnel, falls: sec(falls) })),
    lights: sec(s.lights.out),
    steam: steam ? [sec(steam.from), sec(steam.until)] : null,
    // Nobody noted the minute of each one, so they are spread evenly.
    rockets: rockets
      ? Array.from({ length: rockets.count }, (_, i) => {
          const [a, b] = [sec(rockets.from), sec(rockets.until)];
          return Math.round(a + ((b - a) * i) / Math.max(1, rockets.count - 1));
        })
      : [],
    people: { aboard: s.people.aboard, saved: s.people.saved, died: s.people.died },
    cries: s.cries ? sec(s.cries.until) : null,
    boats: s.boats
      .map(({ id, kind, side, at, seats, lowered, washed, people, reported, rescued, text }) => ({
        id,
        kind,
        side,
        at: metres(at),
        seats,
        lowered: sec(lowered),
        washed: washed ?? false,
        people,
        reported: reported
          ? { t: reported.t ? sec(reported.t) : null, people: reported.people ?? null }
          : null,
        rescued: rescued ? { t: rescued.t ? sec(rescued.t) : null, people: rescued.people } : null,
        text,
      }))
      .sort((a, b) => a.lowered - b.lowered),
    moves: s.moves
      .map(({ t, from, to, people }) => ({ t: sec(t), from: from ?? null, to, people }))
      .sort((a, b) => a.t - b.t),
    rescue: rescue
      ? {
          name: rescue.name,
          form: rescue.form,
          length: metres(rescue.length),
          breadth: metres(rescue.breadth),
          t: sec(rescue.t),
          from: rescue.from,
          flare: rescue.flare ? sec(rescue.flare) : null,
        }
      : null,
    phases: s.phases.map(({ t, what, name }) => ({ t: sec(t), what, name })),
    log: s.log.map(({ t, text }) => ({ t: sec(t), text })),
  };
}

/** A ship sinks once, and nobody leaves it in more than one boat. */
export function downward(s: Sinking): string[] {
  const problems: string[] = [];
  const t = (time: string) => onBoard(time, s.from);
  const inOrder = (what: string, times: string[]) => {
    for (const [i, time] of times.entries()) {
      const before = times[i - 1];
      if (before !== undefined && t(time) < t(before))
        problems.push(`x-sinking: ${what} goes back in time at ${time}`);
    }
  };
  inOrder('the first moment', [s.from, ...(s.phases[0] ? [s.phases[0].t] : [])]);
  inOrder(
    'attitude',
    s.attitude.map((a) => a.t),
  );
  inOrder(
    'course',
    s.course.map((c) => c.t),
  );
  inOrder(
    'phases',
    s.phases.map((p) => p.t),
  );
  inOrder(
    'log',
    s.log.map((l) => l.t),
  );
  if (s.broken) {
    inOrder('the bow', [s.broken.t, ...s.broken.bow.map((a) => a.t)]);
    inOrder('the stern', [s.broken.t, ...s.broken.stern.map((a) => a.t)]);
  }
  const length = metres(s.ship.length);
  const ids = new Set<string>();
  for (const { id, at, people, seats, lowered, rescued } of s.boats) {
    if (ids.has(id)) problems.push(`x-sinking: boat ${id} is there twice`);
    ids.add(id);
    if (metres(at) > length) problems.push(`x-sinking: boat ${id} hangs behind the ship`);
    if (people > seats * 1.25)
      problems.push(`x-sinking: ${people} people do not fit into boat ${id}`);
    if (rescued?.t && t(rescued.t) < t(lowered))
      problems.push(`x-sinking: boat ${id} is rescued before it is lowered`);
  }
  const now = new Map(s.boats.map(({ id, people }) => [id, people]));
  for (const { from, to, people } of s.moves)
    for (const [id, more] of [
      [from, -people],
      [to, people],
    ] as const) {
      if (id === undefined) continue;
      const before = now.get(id);
      if (before === undefined) problems.push(`x-sinking: there is no boat ${id} to move people`);
      else now.set(id, before + more);
      if ((before ?? 0) + more < 0)
        problems.push(`x-sinking: more people leave boat ${id} than it has`);
    }
  for (const { id, rescued } of s.boats)
    if (rescued && now.get(id) !== rescued.people)
      problems.push(
        `x-sinking: boat ${id} should arrive with ${now.get(id)} people, not with ${rescued.people}`,
      );
  const { aboard, saved, died } = s.people;
  if (saved + died !== aboard)
    problems.push(`x-sinking: ${saved} saved and ${died} dead are not ${aboard} people`);
  const left = s.boats.reduce((sum, { people }) => sum + people, 0);
  if (left > aboard) problems.push(`x-sinking: ${left} people leave a ship with ${aboard}`);
  return problems;
}
