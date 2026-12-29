import { setImmediate as soon } from 'node:timers/promises';

let line: Promise<unknown> = Promise.resolve();

/**
 * The server does one thing at a time. Whoever has a lot to do waits here after each part of it, and
 * everybody else comes first. Long works stand in one line, so that ten of them are no slower for
 * the others than one.
 */
export function othersFirst(): Promise<unknown> {
  line = line.then(() => soon());
  return line;
}
