import { describe, expect, it } from 'vitest';
import { plainText } from './upstream.ts';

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
