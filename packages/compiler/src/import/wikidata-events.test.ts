import { describe, expect, it } from 'vitest';
import { kindOf, tellApart } from './wikidata-events.ts';

function instanceOf(...ids: string[]): Parameters<typeof kindOf>[0] {
  const P31 = ids.map((id) => ({ rank: 'normal', mainsnak: { datavalue: { value: { id } } } }));
  return { claims: { P31 } };
}
const TERRORIST_ATTACK = 'Q2223653';
const ASSASSINATION = 'Q3882219';
const TREATY = 'Q131569';

function events(...known: [title: string, start: string][]) {
  const records = known.map(([title, start]) => ({
    title: { de: title, en: title },
    time: { start },
  }));
  tellApart(records);
  return records.map((r) => r.title);
}

describe('the kind of an imported event', () => {
  it('is no disaster when people did it', () => {
    expect(kindOf(instanceOf('Q1', TERRORIST_ATTACK), 'event.disaster')).toBe('event.atrocity');
  });

  it('is politics when a politician was killed, whatever else it was', () => {
    expect(kindOf(instanceOf(TERRORIST_ATTACK, ASSASSINATION), 'event.disaster')).toBe(
      'event.politics',
    );
  });

  it('stays what its class says', () => {
    expect(kindOf(instanceOf('Q1'), 'event.disaster')).toBe('event.disaster');
    expect(kindOf(instanceOf(TREATY, TERRORIST_ATTACK), 'event.battle')).toBe('event.battle');
    expect(kindOf({ claims: {} }, 'event.disaster')).toBe('event.disaster');
  });
});

describe('events with the same title', () => {
  it('carry their year', () => {
    expect(events(['Vertrag von Paris', '1763-02-10'], ['Vertrag von Paris', '1815'])).toEqual([
      { de: 'Vertrag von Paris (1763)', en: 'Vertrag von Paris (1763)' },
      { de: 'Vertrag von Paris (1815)', en: 'Vertrag von Paris (1815)' },
    ]);
  });

  it('count the years before our era as people do', () => {
    expect(events(['Mantineia', '-0417'], ['Mantineia', '-0361-07-04'])).toEqual([
      { de: 'Mantineia (418 v. Chr.)', en: 'Mantineia (418 BCE)' },
      { de: 'Mantineia (362 v. Chr.)', en: 'Mantineia (362 BCE)' },
    ]);
  });

  it('are the only ones that change', () => {
    expect(events(['Austerlitz', '1805-12-02'], ['Jena', '1806-10-14'])).toEqual([
      { de: 'Austerlitz', en: 'Austerlitz' },
      { de: 'Jena', en: 'Jena' },
    ]);
  });
});
