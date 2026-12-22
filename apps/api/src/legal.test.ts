import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { legalPage, readOperator } from './legal.ts';

const folder = mkdtempSync(path.join(tmpdir(), 'atlas-legal-'));
afterAll(() => rmSync(folder, { recursive: true }));
const write = (content: unknown) => {
  const file = path.join(folder, 'operator.json');
  writeFileSync(file, JSON.stringify(content));
  return file;
};
const operator = {
  name: 'Ada & Co',
  address: ['Example Street 1', '12345 Town'],
  email: 'a@b.org',
};

describe('the operator', () => {
  it('is optional', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(readOperator(undefined)).toBeNull();
    expect(readOperator(path.join(folder, 'nobody.json'))).toBeNull();
    expect(warn).toHaveBeenCalledOnce();
  });
  it('is read from a file', () => expect(readOperator(write(operator))).toEqual(operator));
  it.each([
    ['name', { ...operator, name: ' ' }],
    ['email', { ...operator, email: undefined }],
    ['address', { ...operator, address: 'Example Street 1' }],
    ['phone', { ...operator, phone: 5 }],
  ])('must be complete: %s', (key, broken) =>
    expect(() => readOperator(write(broken))).toThrow(`"${key}"`),
  );
});

describe('the page', () => {
  it('names the operator in both languages and nothing that was not given', () => {
    for (const locale of ['de', 'en'] as const) {
      const page = legalPage(operator, locale);
      expect(page).toContain('Ada &amp; Co<br>Example Street 1<br>12345 Town');
      expect(page).not.toMatch(/undefined|Telefon|Phone|Wo der Server steht|Where the server/);
    }
    const full = legalPage({ ...operator, phone: '+49 1', host: 'Host <1>' }, 'de');
    expect(full).toContain('Telefon: +49 1');
    expect(full).toContain('Bei Host &lt;1&gt;.');
  });
});
