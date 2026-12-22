import { type Script, script } from '@atlas/speech';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Observable } from '../engine/emitter.ts';
import { Narrator, type Position } from './narrator.ts';
import { pace, type Voice } from './voice.ts';

const said: string[] = [];
const voice: Voice = {
  locales: new Observable(['de'] as const),
  say(sentence, _locale, on) {
    said.push(sentence.spoken);
    return pace(sentence, on);
  },
};
const text: Script = script('Es beginnt. Dann kommt der 7. März. Es endet.', 'de');

beforeEach(() => {
  said.length = 0;
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

it('reads every sentence once and moves word by word', () => {
  const narrator = new Narrator(voice);
  const seen: Position[] = [];
  narrator.position.subscribe(() => seen.push(narrator.position.get()));
  const done = vi.fn();
  narrator.read(text, 'de', done);
  vi.advanceTimersByTime(30_000);
  expect(said).toEqual(['Es beginnt.', 'Dann kommt der siebte März.', 'Es endet.']);
  expect(done).toHaveBeenCalledOnce();
  expect(seen.filter((p) => p.sentence === 1).map((p) => p.word)).toEqual([-1, 0, 1, 2, 3, 4]);
  expect(narrator.position.get().sentence).toBe(3);
});

it('goes on with the sentence that was interrupted', () => {
  const narrator = new Narrator(voice);
  const done = vi.fn();
  const stop = narrator.read(text, 'de', done);
  vi.advanceTimersByTime(2_600);
  stop();
  expect(said).toHaveLength(2);
  vi.advanceTimersByTime(30_000);
  expect(said).toHaveLength(2);
  expect(done).not.toHaveBeenCalled();
  narrator.read(text, 'de', done);
  vi.advanceTimersByTime(30_000);
  expect(said.slice(2)).toEqual(['Dann kommt der siebte März.', 'Es endet.']);
  expect(done).toHaveBeenCalledOnce();
});
