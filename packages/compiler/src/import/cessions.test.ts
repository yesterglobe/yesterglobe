import { describe, expect, it } from 'vitest';
import type { Polygon } from '../geo/rings.ts';
import { type Land, peoplesOf, succeed, together } from './cessions.ts';

const peoples = {
  shawnee: { de: 'Shawnee', en: 'Shawnee', names: ['Shawnee'] },
  hidatsa: {
    de: 'Hidatsa',
    en: 'Hidatsa',
    names: ['Fort Berthold'],
    beside: { 'Gros Ventre': ['Mandan'] },
  },
  'gros-ventre': { de: 'Gros Ventre', en: 'Gros Ventre', names: ['Gros Ventre'] },
  mandan: { de: 'Mandan', en: 'Mandan', names: ['Mandan', 'Fort Berthold'] },
  ojibwe: { de: 'Ojibwe', en: 'Ojibwe', names: ['Chippewa', 'Pillager'] },
};

describe('the peoples of a treaty', () => {
  it('have the names they use today, each only once', () => {
    expect(peoplesOf(['Pillager', 'Chippewa', 'Shawnee'], peoples).peoples).toEqual([
      'shawnee',
      'ojibwe',
    ]);
  });

  it('can share a name in the source, and their neighbours tell them apart', () => {
    expect(peoplesOf(['Gros Ventre', 'Mandan'], peoples).peoples).toEqual(['hidatsa', 'mandan']);
    expect(peoplesOf(['Gros Ventre'], peoples).peoples).toEqual(['gros-ventre']);
  });

  it('may live on one land that has a name of its own', () => {
    expect(peoplesOf(['Fort Berthold'], peoples).peoples).toEqual(['hidatsa', 'mandan']);
  });

  it('are reported when nobody knows them', () => {
    expect(peoplesOf(['Shawnee', 'Shawano'], peoples).unknown).toEqual(['Shawano']);
  });

  it('are written as a list that says how many are missing', () => {
    expect(together(['shawnee'], peoples).de).toBe('Shawnee');
    expect(together(['shawnee', 'mandan', 'ojibwe'], peoples)).toEqual({
      de: 'Shawnee, Mandan und Ojibwe',
      en: 'Shawnee, Mandan and Ojibwe',
    });
    expect(together(Object.keys(peoples), peoples).de).toBe(
      'Shawnee, Hidatsa, Gros Ventre und 2 weitere',
    );
  });
});

describe('land that was given up', () => {
  const square = (west: number, size = 10): Polygon => [
    [
      [west, 0],
      [west + size, 0],
      [west + size, size],
      [west, size],
      [west, 0],
    ],
  ];
  const land = (who: string, days: string[], polygon: Polygon): Land => ({
    peoples: [who],
    days,
    polygons: [polygon],
  });
  const spans = (lands: Land[]) =>
    Object.fromEntries(
      succeed(lands, '1783-09-03').map(({ land: l, from, to }) => [l.peoples[0], [from, to]]),
    );
  const west = ({ land: l }: { land: Land }) => l.polygons[0]?.[0]?.map(([x]) => x) ?? [];

  it('belongs to its people until the last treaty about it', () => {
    expect(spans([land('sauk', ['1804-11-03', '1816-05-13'], square(0))])).toEqual({
      sauk: ['1783-09-03', '1816-05-13'],
    });
  });

  it('goes to the people that had to move there only after the others had left', () => {
    const lands = [
      land('lenape', ['1854-05-06'], square(1, 5)),
      land('kaw', ['1825-06-03'], square(0)),
      land('osage', ['1825-06-02'], square(20)),
    ];
    expect(spans(lands)).toEqual({
      kaw: ['1783-09-03', '1825-06-03'],
      lenape: ['1825-06-03', '1854-05-06'],
      osage: ['1783-09-03', '1825-06-02'],
    });
  });

  it('is cut where only a piece of it was free before', () => {
    const found = succeed(
      [land('sauk', ['1804-11-03'], square(0)), land('meskwaki', ['1842-10-11'], square(6, 10))],
      '1783-09-03',
    ).filter(({ land: l }) => l.peoples[0] === 'meskwaki');
    expect(found.map(({ from }) => from).sort()).toEqual(['1783-09-03', '1804-11-03']);
    const shared = found.find(({ from }) => from === '1804-11-03');
    expect(shared && [Math.min(...west(shared)), Math.max(...west(shared))]).toEqual([6, 10]);
  });

  it('was home before to whoever gave up the ground next to it too', () => {
    const lands = [
      land('illinois', ['1818-09-25'], square(0, 9)),
      land('kickapoo', ['1819-07-30'], square(0, 9)),
      land('kickapoo', ['1819-08-30'], square(0)),
    ];
    const rest = succeed(lands, '1783-09-03').filter(({ to }) => to === '1819-08-30');
    expect(rest.map(({ from }) => from).sort()).toEqual(['1783-09-03', '1819-07-30']);
  });

  it('may lie empty between the two, until a treaty promises it', () => {
    const lands = [
      land('quapaw', ['1818-08-24'], square(0)),
      land('cherokee', ['1828-05-06', '1835-12-29'], square(0)),
    ];
    expect(spans(lands).cherokee).toEqual(['1828-05-06', '1835-12-29']);
  });

  describe('except for what was reserved', () => {
    const end = [{ until: '1894-08-15' }];
    const reserved = (
      who: string,
      since: string,
      polygon: Polygon,
      today: Polygon[],
      lost: NonNullable<Land['reserved']>['lost'] = end,
    ): Land => ({ ...land(who, [since], polygon), reserved: { since, today, lost } });
    const of = (who: string, lands: Land[]) =>
      succeed(lands, '1783-09-03')
        .filter(({ land: l }) => l.peoples[0] === who)
        .map((found) => ({ days: [found.from, found.to], west: Math.min(...west(found)) }));

    it('stays with the people when they give up the land around it', () => {
      const lands = [
        land('yakama', ['1855-06-09'], square(0)),
        reserved('yakama', '1855-06-09', square(2, 4), [square(2, 4)]),
      ];
      expect(of('yakama', lands)).toEqual([
        { days: ['1783-09-03', '1855-06-09'], west: 0 },
        { days: ['1855-06-09', null], west: 2 },
      ]);
    });

    it('lasts only where there is a reservation today', () => {
      const lands = [reserved('blackfeet', '1888-05-01', square(0), [square(4, 10)])];
      expect(of('blackfeet', lands)).toEqual([
        { days: ['1783-09-03', null], west: 4 },
        { days: ['1783-09-03', '1894-08-15'], west: 0 },
      ]);
    });

    it('can be lost piece by piece, from the east', () => {
      const lost = [{ until: '1904-04-23', eastOf: 7 }, { until: '1907-03-02' }];
      const lands = [reserved('lakota', '1889-03-02', square(0), [], lost)];
      expect(of('lakota', lands)).toEqual([
        { days: ['1783-09-03', '1904-04-23'], west: 7 },
        { days: ['1783-09-03', '1907-03-02'], west: 0 },
      ]);
    });

    it('ends the land of another people on that day, and only there', () => {
      const lands = [
        land('cherokee', ['1833-02-14', '1893-03-03'], square(0)),
        land('kaw', ['1825-06-03'], square(0)),
        reserved('osage', '1870-07-15', square(6, 4), [square(6, 4)]),
      ];
      expect(of('osage', lands)).toEqual([{ days: ['1870-07-15', null], west: 6 }]);
      expect(of('cherokee', lands).map(({ days }) => days)).toEqual([
        ['1833-02-14', '1870-07-15'],
        ['1833-02-14', '1893-03-03'],
      ]);
    });

    it('was never the land of those who came later', () => {
      const lands = [
        land('navajo', ['1868-06-01'], square(0)),
        reserved('hopi', '1783-09-03', square(4, 2), [square(4, 2)]),
      ];
      expect(of('hopi', lands)).toEqual([{ days: ['1783-09-03', null], west: 4 }]);
      expect(of('navajo', lands)).toHaveLength(1);
    });
  });
});
