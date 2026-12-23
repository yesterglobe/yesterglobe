import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pauseOf, plainText, Upstream } from './upstream.ts';

describe('a service that asks for a pause', () => {
  let folder = '';
  const picture = () => new Response('x', { headers: { 'Content-Type': 'image/jpeg' } });
  const refusal = () => new Response('', { status: 429, headers: { 'Retry-After': '600' } });
  const ask = vi.fn(async () => picture());

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'upstream-'));
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.stubGlobal('fetch', ask);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    ask.mockReset();
    rmSync(folder, { recursive: true, force: true });
  });

  it('is left alone until the pause is over', async () => {
    const upstream = new Upstream(folder);
    ask.mockResolvedValueOnce(refusal()).mockImplementation(async () => picture());
    expect(await upstream.picture('A.jpg', 960)).toBeNull();
    vi.advanceTimersByTime(599_000);
    expect(await upstream.picture('A.jpg', 960)).toBeNull();
    expect(await upstream.picture('B.jpg', 960)).toBeNull();
    expect(ask).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(2_000);
    expect(await upstream.picture('A.jpg', 960)).not.toBeNull();
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('does not stop what we already have, nor other services', async () => {
    const upstream = new Upstream(folder);
    ask.mockResolvedValueOnce(picture()).mockResolvedValueOnce(refusal());
    await upstream.picture('A.jpg', 960);
    await upstream.picture('B.jpg', 960);
    expect(await upstream.picture('A.jpg', 960)).not.toBeNull();
    ask.mockResolvedValueOnce(new Response('x', { headers: { 'Content-Type': 'image/png' } }));
    expect(await upstream.relief(3, 1, 1)).not.toBeNull();
  });

  it('may name seconds, a date or nothing', () => {
    vi.setSystemTime('2026-12-23T10:00:00Z');
    expect(pauseOf('600')).toBe(600_000);
    expect(pauseOf('Wed, 23 Dec 2026 10:05:00 GMT')).toBe(300_000);
    expect(pauseOf('Wed, 23 Dec 2026 09:00:00 GMT')).toBe(60_000);
    expect(pauseOf(null)).toBe(60_000);
    expect(pauseOf('999999')).toBe(3_600_000);
  });
});

describe('credits from Wikimedia Commons', () => {
  it('drops tags and reads entities', () => {
    expect(plainText('<a href="/x">Smith &amp; Sons</a>,\n&quot;Press&quot;&nbsp;Office')).toBe(
      'Smith & Sons , "Press" Office',
    );
  });

  it('decodes only once', () => {
    expect(plainText('&amp;quot; is how HTML writes a quote')).toBe(
      '&quot; is how HTML writes a quote',
    );
  });

  it('cuts long credits', () => {
    expect(plainText('a'.repeat(200))).toHaveLength(90);
  });
});
