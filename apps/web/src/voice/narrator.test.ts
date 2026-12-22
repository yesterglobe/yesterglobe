import { script } from '@atlas/speech';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Observable } from '../engine/emitter.ts';
import { Narrator, type Position } from './narrator.ts';
import { type Line, type Progress, pace } from './voice.ts';

const said: string[] = [];
const speaker = (name: string) => ({
  say(line: Line, on: Progress) {
    said.push(name + line.sentence.spoken);
    return pace(line.sentence, on);
  },
});
const prepare = vi.fn(() => Promise.resolve({} as AudioBuffer));
const recorded = { ...speaker('* '), prepare, wake: vi.fn() };
const device = { ...speaker(''), locales: new Observable(['de'] as const) };
const text: Line[] = script('Es beginnt. Dann kommt der 7. März. Es endet.', 'de').map(
  (sentence) => ({ sentence, locale: 'de' }),
);

beforeEach(() => {
  said.length = 0;
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

it('reads every sentence once and moves word by word', () => {
  const narrator = new Narrator(recorded, device);
  const seen: Position[] = [];
  narrator.position.subscribe(() => seen.push(narrator.position.get()));
  const done = vi.fn();
  narrator.read(text, done);
  vi.advanceTimersByTime(30_000);
  expect(said).toEqual(['Es beginnt.', 'Dann kommt der siebte März.', 'Es endet.']);
  expect(done).toHaveBeenCalledOnce();
  expect(seen.filter((p) => p.sentence === 1).map((p) => p.word)).toEqual([-1, 0, 1, 2, 3, 4]);
  expect(narrator.position.get().sentence).toBe(3);
});

it('goes on with the sentence that was interrupted', () => {
  const narrator = new Narrator(recorded, device);
  const done = vi.fn();
  const stop = narrator.read(text, done);
  vi.advanceTimersByTime(2_600);
  stop();
  expect(said).toHaveLength(2);
  vi.advanceTimersByTime(30_000);
  expect(said).toHaveLength(2);
  expect(done).not.toHaveBeenCalled();
  narrator.read(text, done);
  vi.advanceTimersByTime(30_000);
  expect(said.slice(2)).toEqual(['Dann kommt der siebte März.', 'Es endet.']);
  expect(done).toHaveBeenCalledOnce();
});

it('prefers recordings, loads them ahead and lets the device fill the gaps', () => {
  const narrator = new Narrator(recorded, device);
  const lines = text.map((line, i) => ({ ...line, recording: i === 1 ? null : `/${i}.mp3` }));
  narrator.read(lines, () => {});
  expect(prepare.mock.calls.flat()).toEqual(['/0.mp3', '/2.mp3']);
  vi.advanceTimersByTime(30_000);
  expect(said).toEqual(['* Es beginnt.', 'Dann kommt der siebte März.', '* Es endet.']);
});
