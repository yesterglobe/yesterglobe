import { type Calendar, type Instant, parseDate, parseSpan } from '@atlas/chronology';
import { type CitationInput, type LonLat, Scene, Sinking, Voyage } from '@atlas/format';
import { downward } from './build/sinking.ts';
import type { Atlas, LoadedRecord } from './load.ts';
import { takes } from './voice/takes.ts';
import { seconds } from './voyage/path.ts';

/** About 1840: from then on railways and steamships carry people. */
const STEAM = parseDate('1840').earliest;
/** A month, in days. */
const HEADING = 30;

export interface Report {
  errors: string[];
  warnings: string[];
}

/** Rules that look at more than one file. Errors stop a build, warnings ask for a second look. */
export function inspect(atlas: Atlas): Report {
  const errors = [...atlas.problems];
  const warnings: string[] = [];
  const byId = new Map<string, LoadedRecord>();
  for (const item of atlas.records) {
    const twin = byId.get(item.record.id);
    if (twin) errors.push(`${item.file}: id "${item.record.id}" is already used in ${twin.file}`);
    byId.set(item.record.id, item);
  }

  const unused = new Set(atlas.recordings);
  for (const { record, dataset, file } of atlas.records) {
    const error = (message: string) => errors.push(`${file}: ${message}`);
    const warn = (message: string) => warnings.push(`${file}: ${message}`);
    const refer = (id: string | undefined, from: string) => {
      if (id && !byId.has(id)) error(`${from} points to "${id}", which does not exist`);
    };
    const { components } = record;

    if (!atlas.kinds[record.kind])
      error(`kind "${record.kind}" is not in data/ontology/kinds.json`);
    for (const required of requirements(atlas, record.kind)) {
      if (!(required in components))
        error(`a record of kind "${record.kind}" needs the component "${required}"`);
    }
    if (dataset.origin === 'curated' && record.sources.length === 0)
      error('a curated record needs a source');
    for (const citation of citations(record)) {
      if (!citation.source && !citation.url) error('a citation needs a source or a url');
      if (citation.source && !atlas.sources.has(citation.source)) {
        error(`source "${citation.source}" is not in data/sources`);
      }
    }

    components.parties?.forEach((party) => {
      refer(party.actor, 'parties');
    });
    components.relations?.forEach((relation) => {
      refer(relation.to, 'relations');
    });
    components.metrics?.forEach((metric) => {
      refer(metric.of, 'metrics');
    });
    components.story?.steps.forEach((step) => {
      refer(step.focus, 'story');
    });

    for (const [locale, steps] of Object.entries(takes(record, atlas.voices) ?? {})) {
      for (const take of steps.flat()) unused.delete(take.file);
      const missing = steps.flat().filter((take) => !atlas.recordings.has(take.file)).length;
      if (missing > 0)
        warn(`${missing} sentences (${locale}) have no recording yet, see npm run data:voice`);
    }

    const span = parseSpan(record.time);
    const { advance, track } = components;
    if (advance) {
      refer(advance.actor, 'advance.actor');
      for (const id of advance.against) refer(id, 'advance.against');
      const held = advance.heldUntil && parseDate(advance.heldUntil).latest;
      // A front that already stands when it begins is made of places taken long before.
      const standing = advance.anchors.every(
        ({ t }) => parseDate(t).earliest < span.start.earliest,
      );
      for (const anchor of advance.anchors) {
        const t = parseDate(anchor.t).earliest;
        // Places taken soon after the map lets go of a front only show where it was heading.
        const ahead = held && t > held && t < held + HEADING;
        if ((t < span.start.earliest && !standing) || (span.end && t > span.end.latest && !ahead)) {
          warn(`${anchor.place} changes hands on ${anchor.t}, outside the time of the record`);
        }
      }
      for (const pocket of advance.pockets) {
        if (parseDate(pocket.fell).earliest < parseDate(pocket.encircled).earliest) {
          error(`the pocket ${pocket.place} falls before it is encircled`);
        }
      }
      for (const halt of advance.halts) {
        if (parseDate(halt.until).earliest <= parseDate(halt.from).earliest) {
          error(`the halt from ${halt.from} ends before it begins`);
        }
      }
    }
    if (components['x-scene'] !== undefined) {
      const { success, data, error: wrong } = Scene.safeParse(components['x-scene']);
      for (const { path, message } of wrong?.issues ?? [])
        error(`x-scene.${path.join('.')}: ${message}`);
      if (success) for (const problem of ordered(data)) error(problem);
    }
    if (components['x-voyage'] !== undefined) {
      const { success, data, error: wrong } = Voyage.safeParse(components['x-voyage']);
      for (const { path, message } of wrong?.issues ?? [])
        error(`x-voyage.${path.join('.')}: ${message}`);
      if (success) for (const problem of forward(data)) error(problem);
    }
    if (components['x-sinking'] !== undefined) {
      const { success, data, error: wrong } = Sinking.safeParse(components['x-sinking']);
      for (const { path, message } of wrong?.issues ?? [])
        error(`x-sinking.${path.join('.')}: ${message}`);
      if (success) for (const problem of downward(data)) error(problem);
    }
    if (track) {
      refer(track.actor, 'track.actor');
      let previous: { t: Instant; at: LonLat } | null = null;
      for (const point of track.path) {
        const t = parseDate(point.t).earliest;
        if (previous && t < previous.t) error(`track goes back in time at ${point.t}`);
        if (previous && track.means !== 'air') {
          const speed = distanceKm(previous.at, point.at) / Math.max(1, t - previous.t);
          // Since the age of steam people and goods travel as fast as ships and trains do.
          const carried = ['person', 'trade'].includes(track.means) && t > STEAM;
          // Tanks and lorries that meet no resistance cross half a country in a day.
          const march = track.means === 'armour' ? 400 : 160;
          // The fastest ships hold 29 knots for days.
          const limit = track.means === 'naval' || carried ? 1300 : march;
          if (speed > limit)
            warn(`${Math.round(speed)} km per day up to ${point.place ?? point.t} seems too fast`);
        }
        previous = { t, at: point.at };
      }
    }
  }
  if (unused.size > 0)
    warnings.push(
      `data/voice: ${unused.size} recordings belong to no sentence any more, see npm run data:voice`,
    );
  return { errors, warnings };
}

export function check(atlas: Atlas): boolean {
  const { errors, warnings } = inspect(atlas);
  for (const line of warnings) console.log(`warning  ${line}`);
  // Nobody reads the log of a check that passed, so GitHub shows these on the pull request.
  if (process.env.GITHUB_ACTIONS && warnings.length > 0)
    console.log(`::warning::${warnings.join('\n').replace(/%/g, '%25').replace(/\r?\n/g, '%0A')}`);
  for (const line of errors) console.error(`error    ${line}`);
  const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
  console.log(
    `${count(atlas.records.length, 'record')} in ${count(atlas.datasets.length, 'dataset')}, ${count(errors.length, 'error')}, ${count(warnings.length, 'warning')}`,
  );
  return errors.length === 0;
}

/** Nobody walks through a gate before it opens, and an outbreak has one well to ask about. */
function ordered({ time, gates, crowds, outbreak, fire, eruption }: Scene): string[] {
  const problems: string[] = [];
  if (outbreak && outbreak.wells.filter(({ suspect }) => suspect).length !== 1)
    problems.push('x-scene: exactly one well of an outbreak is the suspect');
  if (fire) problems.push(...burning(fire, typeof time === 'string' ? undefined : time.calendar));
  if (eruption)
    problems.push(...burying(eruption, typeof time === 'string' ? undefined : time.calendar));
  for (const { name, checked, opened, passed } of gates) {
    const from = parseDate((checked ?? opened).t).earliest;
    if (from > parseDate(opened.t).earliest)
      problems.push(`x-scene: ${name.en} opens before anybody is checked there`);
    if (passed.some(({ time }) => parseSpan(time).start.earliest < from))
      problems.push(`x-scene: people pass ${name.en} before it opens`);
  }
  for (const { counts, until } of crowds) {
    const times = [...counts.map(({ t }) => t), until].map((t) => parseDate(t).earliest);
    if (times.some((t, i) => t < (times[i - 1] ?? t)))
      problems.push(`x-scene: a crowd goes back in time at ${counts[0]?.t}`);
  }
  return problems;
}

/** A fire starts once, and nothing burns before that. */
function burning({ places, wind }: NonNullable<Scene['fire']>, calendar?: Calendar): string[] {
  const problems: string[] = [];
  const momentOf = (t: string) => parseDate(t, calendar).latest;
  const starts = places.filter(({ what }) => what === 'begins');
  const [start] = starts;
  if (!start || starts.length > 1) problems.push('x-scene: a fire begins at exactly one place');
  for (const { id, t } of places)
    if (start && momentOf(t) < momentOf(start.t))
      problems.push(`x-scene: ${id} burns before the fire begins`);
  for (const [i, { t }] of wind.entries())
    if (momentOf(t) < momentOf(wind[i - 1]?.t ?? t))
      problems.push(`x-scene: the wind goes back in time at ${t}`);
  const ids = places.map(({ id }) => id);
  for (const id of new Set(ids.filter((id, i) => ids.indexOf(id) !== i)))
    problems.push(`x-scene: two places of the fire are called "${id}"`);
  for (const { id, short, text } of places)
    if ((short === undefined) !== (text === undefined))
      problems.push(`x-scene: ${id} needs both a short and a long text, or none`);
  return problems;
}

/** A voyage only knows one direction in time, and nobody follows a craft that is not there. */
function forward({ crafts, phases, log, walks, things }: Voyage): string[] {
  const problems: string[] = [];
  const lines = [
    ...crafts.map(({ id, path }) => [`the path of ${id}`, path] as const),
    ...walks.map(({ who, path }) => [`the walk of ${who.en}`, path] as const),
    ['a phase', phases] as const,
    ['the log', log] as const,
  ];
  for (const [name, line] of lines)
    for (const [i, { t }] of line.entries()) {
      const before = line[i - 1];
      if (before && seconds(t) < seconds(before.t))
        problems.push(`x-voyage: ${name} goes back in time at ${t}`);
    }
  const ids = new Set(crafts.map(({ id }) => id));
  const named = [
    ...phases.map(({ follow }) => follow),
    ...crafts.flatMap(({ path }) => path.flatMap(({ beside }) => beside ?? [])),
  ];
  for (const id of new Set(named))
    if (!ids.has(id)) problems.push(`x-voyage: there is no craft "${id}"`);
  for (const { name, t, until } of things)
    if (until && seconds(until) <= seconds(t))
      problems.push(`x-voyage: ${name.en} is gone before it is there`);
  return problems;
}

/** A kind inherits what its parents require. */
function requirements(atlas: Atlas, kind: string): string[] {
  const parts = kind.split('.');
  return parts.flatMap((_, i) => atlas.kinds[parts.slice(0, i + 1).join('.')]?.requires ?? []);
}

/** Finds citations at any depth, so that new components are covered without touching this file. */
/** What fell first lies below, and a cloud of ash cannot come before the mountain breaks out. */
function burying(
  { column, layers, roofs, currents, reached, places }: NonNullable<Scene['eruption']>,
  calendar?: Calendar,
): string[] {
  const problems: string[] = [];
  const at = (t: string) => parseDate(t, calendar).earliest;
  const rises = (what: string, times: readonly string[]) => {
    for (const [i, t] of times.entries())
      if (at(t) < at(times[i - 1] ?? t))
        problems.push(`x-scene: ${what} goes back in time at ${t}`);
  };
  const begins = column[0]?.t;
  rises(
    'the column',
    column.map(({ t }) => t),
  );
  rises(
    'the currents',
    currents.map(({ t }) => t),
  );
  let over = Number.NEGATIVE_INFINITY;
  for (const { name, time } of layers) {
    const { start, end } = parseSpan(time);
    if (start.earliest < over) problems.push(`x-scene: ${name.en} falls before the layer below it`);
    over = (end ?? start).earliest;
  }
  if (roofs.from > roofs.to)
    problems.push('x-scene: the weakest roof holds more than the strongest');
  for (const { name, t } of [...currents, ...reached])
    if (begins && at(t) < at(begins))
      problems.push(`x-scene: ${name.en} is reached before the mountain breaks out`);
  const ids = [...currents, ...reached, ...places].map(({ id }) => id);
  for (const id of new Set(ids.filter((id, i) => ids.indexOf(id) !== i)))
    problems.push(`x-scene: two places of the eruption are called "${id}"`);
  return problems;
}

function citations(value: unknown): CitationInput[] {
  if (Array.isArray(value)) return value.flatMap(citations);
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, child]) =>
    key === 'sources' && Array.isArray(child) ? (child as CitationInput[]) : citations(child),
  );
}

export function distanceKm(a: LonLat, b: LonLat): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b[1] - a[1]) * rad) / 2) ** 2 +
    Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(((b[0] - a[0]) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}
