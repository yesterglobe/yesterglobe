import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { Sinking } from '@atlas/format';
import { describe, expect, it } from 'vitest';
import { buildSinking, downward, metres, minutesOf, onBoard } from './sinking.ts';

const file = path.resolve(
  import.meta.dirname,
  '../../../../data/datasets/titanic/events/sinking-of-the-titanic.json',
);
const record = JSON.parse(await readFile(file, 'utf8'));
const titanic = () => Sinking.parse(structuredClone(record.components['x-sinking']));

describe('the clock on board', () => {
  it('goes on after midnight', () => {
    expect(onBoard('23:40', '23:30') - onBoard('23:30', '23:30')).toBe(600);
    expect(onBoard('0:05', '23:30') - onBoard('23:55', '23:30')).toBe(600);
    // A story that begins in the morning does not.
    expect(onBoard('0:05', '9:00')).toBe(300);
  });

  it('knows how far it was behind Greenwich', () => {
    expect(minutesOf('-02:58')).toBe(-178);
    expect(minutesOf('+01:30')).toBe(90);
  });

  it('shows the same moment as the time of the record', () => {
    const built = buildSinking({ record });
    const collision = Date.UTC(1912, 3, 15, 2, 38) / 86_400_000;
    expect(built.zero + (built.iceberg.t + 0) / 86_400).toBeCloseTo(collision, 6);
  });
});

it('turns feet into metres', () => {
  expect(metres('852.5 ft')).toBeCloseTo(259.84, 2);
  expect(metres('30 m')).toBe(30);
});

describe('a sinking', () => {
  it('has the boats of the Titanic in the order in which they left', () => {
    const { boats, people } = buildSinking({ record });
    expect(boats).toHaveLength(20);
    expect(boats[0]?.id).toBe('7');
    expect(boats.reduce((sum, { seats }) => sum + seats, 0)).toBe(1178);
    const last = boats.filter(({ rescued }) => rescued !== null);
    expect(
      last.reduce((sum, { rescued }) => sum + (rescued?.people ?? 0), 0),
    ).toBeGreaterThanOrEqual(people.saved);
    expect(downward(titanic())).toEqual([]);
  });

  it('is refused if the numbers do not fit together', () => {
    const wrong = (change: (s: Sinking) => void) => {
      const s = titanic();
      change(s);
      return downward(s).join('\n');
    };
    expect(wrong((s) => void Object.assign(s.people, { saved: 713 }))).toContain(
      'are not 2208 people',
    );
    expect(wrong((s) => void s.attitude.reverse())).toContain('goes back in time');
    expect(wrong((s) => void s.boats.push(...s.boats.slice(0, 1)))).toContain('is there twice');
    expect(wrong((s) => void s.moves.shift())).toContain('should arrive with');
    expect(wrong((s) => void s.moves.push({ t: '3:00', from: '1', to: '99', people: 90 }))).toMatch(
      /more people leave boat 1.*\n.*no boat 99/,
    );
  });
});
