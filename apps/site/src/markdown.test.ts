import { describe, expect, it } from 'vitest';
import { plain, renderMarkdown, strip } from './markdown.ts';

const html = (source: string) => renderMarkdown(source).html;

describe('markdown', () => {
  it('writes paragraphs, emphasis, code and links', () => {
    expect(html('A **bold** and _soft_ `a_b*c` [link](/x).')).toBe(
      '<p>A <strong>bold</strong> and <em>soft</em> <code>a_b*c</code> <a href="/x">link</a>.</p>',
    );
  });

  it('never lets markup through', () => {
    expect(html('<script>alert(1)</script> & "x"')).toBe(
      '<p>&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;x&quot;</p>',
    );
    expect(html('[a](/x"onclick=1)')).toContain('href="/x&quot;onclick=1"');
  });

  it('gives headings an address, twice the same one with a number', () => {
    const { html: out, headings } = renderMarkdown('# Größe & `Maß`\n\n## Teil\n\n## Teil');
    expect(out).toContain('<h1 id="groesse-mass">Größe &amp; <code>Maß</code></h1>');
    expect(headings.map((h) => h.id)).toEqual(['groesse-mass', 'teil', 'teil-2']);
  });

  it('nests lists and keeps code inside of an item', () => {
    expect(html('1. One\n\n   ```sh\n   ls\n   ```\n\n2. Two\n   - a\n   - b')).toBe(
      '<ol><li><p>One</p>\n<pre tabindex="0" data-language="sh"><code>ls</code></pre></li><li>Two\n<ul><li>a</li><li>b</li></ul></li></ol>',
    );
    expect(html('- [x] done\n- [ ] open')).toContain('data-done="true"');
  });

  it('continues an item on the next line, however it is indented', () => {
    expect(html('- one\n  goes on\n- two')).toBe('<ul><li>one\ngoes on</li><li>two</li></ul>');
  });

  it('writes tables, also with a bar inside of code', () => {
    expect(html('| A | B |\n| --- | --- |\n| `a|b` | c \\| d |')).toContain(
      '<td><code>a|b</code></td><td>c | d</td>',
    );
  });

  it('turns a picture on its own line into a figure with its credit', () => {
    expect(html('![A \\[map\\]](/p.jpg "Someone, CC BY 4.0")')).toBe(
      '<figure><img src="/p.jpg" alt="A [map]" loading="lazy" decoding="async"><figcaption>A [map] <cite>Someone, CC BY 4.0</cite></figcaption></figure>',
    );
  });

  it('passes every address through the resolver', () => {
    const { html: out } = renderMarkdown('[ADR](adr/1.md)', { link: (href) => `/docs/${href}` });
    expect(out).toContain('href="/docs/adr/1.md"');
  });

  it('shows text from the data exactly as it is', () => {
    const text = '1. Mai: *nicht* [hier] <b> | a_b_c # x';
    expect(html(plain(text))).toBe('<p>1. Mai: *nicht* [hier] &lt;b&gt; | a_b_c # x</p>');
    expect(strip(plain(text))).toBe(text);
  });

  it('leaves out notes for authors, even if they are nested or never closed', () => {
    expect(html('a <!-- note --> b <!-- two\nlines --> c')).toBe('<p>a  b  c</p>');
    expect(html('a <!<!-- x -->-- b -->')).not.toContain('<!--');
    expect(html('a\n\n<!-- open')).toBe('<p>a</p>');
  });
});
