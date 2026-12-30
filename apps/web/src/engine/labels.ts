import { type Instant, type Locale, monthName, toCivil } from '@atlas/chronology';
import type { RecordSummary } from '@atlas/format';
import { archipelagos } from './archipelago.ts';
import type { ActiveRow, Entity } from './data/territories.ts';
import { fromMercator } from './gl.ts';
import type { GateLabel } from './layers/scene.ts';

export interface StateLabel {
  at: [number, number];
  properties: {
    id: string;
    name: string;
    /** Size of the text at zoom 0. It doubles with every level, like the ground does. */
    s: number;
    /** The largest size it may reach. */
    cap: number;
    spacing: number;
    order: number;
    /** From this zoom level the land has room for the name. */
    min: number;
    /** On the map from one whole level to below the other. Names fade in, but parts do not wait half visible. */
    from: number;
    until: number;
    /** The name of a people, on land that a state may count as its own. */
    people: boolean;
    /** Under a lone island, not on it. */
    below: boolean;
  };
}

/** The chosen event comes first, and what has gone on for more than a year makes room for what is new. */
export function weight(
  { id, salience, start }: Pick<RecordSummary, 'id' | 'salience' | 'start'>,
  now: number,
  chosen: string | null,
): number {
  if (id === chosen) return 10;
  return now - start > 400 ? salience - 1.5 : salience;
}

/** Who holds land as this state. Its parts have the same key but are not it. */
export function holderOf(rows: readonly ActiveRow[], actor: string): Entity | undefined {
  return rows.find(({ entity: e }) => !e.part && `state:${e.key}` === actor)?.entity;
}

/**
 * Names of states, each about half as wide as its land. A state with parts carries its own name
 * while they are small on the screen. From the level at which half of the parts have room for
 * theirs, those take over. A state of small islands is as wide as the sea between them.
 */
export function stateLabels(rows: readonly ActiveRow[], locale: Locale): StateLabel[] {
  // Two datasets may know the same state, and each only some of its islands.
  const states = Map.groupBy(rows, ({ entity }) => `${entity.key} ${entity.name.en}`);
  const islands = new Map<Entity, ActiveRow['isles']>();
  const lands: { entity: Entity; label: [number, number, number]; part: number }[] = [];
  for (const own of states.values()) {
    const [first] = own;
    const small = own.every(({ entity, isles }) => isles.length > 0 && !entity.part);
    if (first && small && !first.entity.people)
      islands.set(
        first.entity,
        own.flatMap(({ isles }) => isles),
      );
    else
      for (const { entity, labels } of own)
        for (const [part, label] of labels.entries()) lands.push({ entity, label, part });
  }
  const groups = [...islands].flatMap(([entity, isles]) =>
    archipelagos(isles)
      .slice(0, 4)
      .map(({ at: [x, y], width, alone }, part) => ({
        entity,
        label: [x, y, width ** 2] as [number, number, number],
        part,
        below: alone,
        atSea: true,
      })),
  );
  const labels = [...lands.map((l) => ({ ...l, below: false, atSea: false })), ...groups]
    .sort((a, b) => b.label[2] - a.label[2])
    .map(({ entity, label: [x, y, area], part, below, atSea }) => {
      const name = entity.name[locale] ?? entity.name.en;
      const [lon, lat] = fromMercator(x, y);
      const longest = Math.max(...name.split(/[\s-]+/).map((w) => w.length), name.length / 2.4);
      const pixels = (Math.sqrt(area) * 512) / (40075 * Math.cos((lat * Math.PI) / 180));
      const s = (pixels * 0.62) / (longest * 0.82);
      const spacing = Math.min(0.32, 0.06 + Math.sqrt(area) / 9000);
      const at: [number, number] = [lon, lat];
      return { entity, at, name, part, s, spacing, min: room(s), below, atSea };
    });

  const turns = new Map<string, number[]>();
  for (const { entity, part, min } of labels)
    if (entity.part && part === 0) turns.set(id(entity), [...(turns.get(id(entity)) ?? []), min]);
  const turnOf = (entity: Entity) => {
    const all = turns.get(id(entity))?.sort((a, b) => a - b);
    // The map takes names away at whole levels only.
    return all && Math.max(2, Math.round(all[all.length >> 1] ?? 0));
  };

  // Peoples come on top, so that they do not take the place of the small states.
  const shown = [false, true].flatMap((people) =>
    labels.filter(({ entity }) => Boolean(entity.people) === people).slice(0, 320),
  );
  return shown.map(({ entity, at, name, part, s, spacing, min, below, atSea }, order) => {
    const turn = turnOf(entity);
    return {
      at,
      properties: {
        id: `${id(entity)} ${entity.part ? `${entity.name.en} ` : ''}${part}`,
        name,
        s,
        cap: entity.people || atSea ? 15 : entity.part ? 17 : 30,
        spacing: entity.people ? 0.02 : spacing,
        order,
        min,
        from: entity.part && turn !== undefined ? Math.max(min - 1, turn) : min - 1,
        until: !entity.part && turn !== undefined ? turn : 99,
        people: Boolean(entity.people),
        below,
      },
    };
  });
}

const id = (entity: Entity) => `${entity.dataset} ${entity.key}`;
const room = (s: number) => Math.log2(9.5 / s) - 0.5;

/** Berlin, and most of the places with a scene so far, had this time. */
const ZONE = 60;

/** "23:30", "gegen 23:30", "9. Nov., 23:30" from the next evening on, or only the day. */
export function gateClock(
  { since, vague }: Pick<GateLabel, 'since' | 'vague'>,
  now: Instant,
  locale: Locale,
): string {
  const { month, day, hour, minute } = toCivil(since + ZONE / 1440 + 1e-6);
  const name = monthName(month, locale, true);
  const date = locale === 'de' ? `${day}. ${name}` : `${day} ${name}`;
  if (vague === 'day') return date;
  const two = (n: number) => String(n).padStart(2, '0');
  const about = vague === 'about' ? { de: 'gegen ', en: 'about ' }[locale] : '';
  const clock = `${about}${two(hour)}:${two(minute)}`;
  return now - since < 0.6 ? clock : `${date}, ${clock}`;
}

/** How many of a house and of its street fell ill and died. */
export function houseDetail({ dead, of: street }: HouseCount, locale: Locale): string {
  const people = street?.people?.toLocaleString(locale === 'de' ? 'de-DE' : 'en-GB');
  if (locale === 'de') {
    const all = people ? ` von ${people} Menschen` : '';
    return `${dead} Tote in diesem Haus${street ? `, ${street.dead}${all} in der Straße` : ''}`;
  }
  const all = people ? ` of ${people} people` : '';
  return `${dead} dead in this house${street ? `, ${street.dead}${all} in the street` : ''}`;
}
export interface HouseCount {
  dead: number;
  of: { people: number | null; dead: number } | undefined;
}
