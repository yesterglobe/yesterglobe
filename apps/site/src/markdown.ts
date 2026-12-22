/**
 * Every page is written as Markdown first and turned into HTML from there. People, search
 * engines and language models therefore read the same words. This covers the part of
 * Markdown that our own texts use, and nothing from outside is ever passed in as HTML.
 */

export interface Heading {
  level: number;
  text: string;
  id: string;
}
export interface Rendered {
  html: string;
  headings: Heading[];
}
export interface MarkdownOptions {
  /** Where a link leads. Relative addresses in our docs point to files in the repository. */
  link?: (href: string) => string;
  /** A drawing that goes into the page itself instead of being loaded. */
  drawing?: (src: string) => string | null;
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Text from the data must not turn into markup by accident. */
export function plain(text: string): string {
  return text
    .replace(/([\\`*_[\]<>|])/g, '\\$1')
    .replace(/^(\s*)([#+-])(\s)/gm, '$1\\$2$3')
    .replace(/^(\s*\d+)([.)])(\s)/gm, '$1\\$2$3');
}

/** An address inside of a link must not end the link. */
export function address(url: string): string {
  return url.replace(/\(/g, '%28').replace(/\)/g, '%29').replace(/ /g, '%20');
}

export function slug(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/ä/g, 'ae')
      .replace(/ö/g, 'oe')
      .replace(/ü/g, 'ue')
      .replace(/ß/g, 'ss')
      .normalize('NFD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'section'
  );
}

export function renderMarkdown(source: string, options: MarkdownOptions = {}): Rendered {
  const headings: Heading[] = [];
  const used = new Map<string, number>();
  const inline = (text: string) => renderInline(text, options);

  function unique(text: string): string {
    const base = slug(text);
    const n = used.get(base) ?? 0;
    used.set(base, n + 1);
    return n === 0 ? base : `${base}-${n + 1}`;
  }

  function blocks(lines: string[]): string {
    const out: string[] = [];
    let i = 0;
    const at = (n: number) => lines[n] ?? '';
    while (i < lines.length) {
      const line = at(i);
      if (!line.trim()) {
        i++;
        continue;
      }
      const fence = /^(\s*)```(\S*)/.exec(line);
      if (fence) {
        const code: string[] = [];
        for (i++; i < lines.length && !/^\s*```\s*$/.test(at(i)); i++)
          code.push(at(i).slice((fence[1] ?? '').length));
        i++;
        const language = fence[2] ? ` data-language="${escapeHtml(fence[2])}"` : '';
        // Focusable, so that wide code can be scrolled with the keyboard.
        out.push(`<pre tabindex="0"${language}><code>${escapeHtml(code.join('\n'))}</code></pre>`);
        continue;
      }
      const heading = /^(#{1,6})\s+(.*?)\s*#*$/.exec(line);
      if (heading) {
        const level = (heading[1] ?? '#').length;
        const text = heading[2] ?? '';
        const id = unique(strip(text));
        headings.push({ level, text: strip(text), id });
        out.push(`<h${level} id="${id}">${inline(text)}</h${level}>`);
        i++;
        continue;
      }
      if (/^(-{3,}|\*{3,})\s*$/.test(line)) {
        out.push('<hr>');
        i++;
        continue;
      }
      if (/^>/.test(line)) {
        const quoted: string[] = [];
        for (; i < lines.length && /^>/.test(at(i)); i++) quoted.push(at(i).replace(/^>\s?/, ''));
        out.push(`<blockquote>${blocks(quoted)}</blockquote>`);
        continue;
      }
      if (/^\|/.test(line) && /^\|?[\s:|-]+\|[\s:|-]*$/.test(at(i + 1))) {
        const rows: string[][] = [];
        const start = i;
        for (; i < lines.length && /^\|/.test(at(i)); i++)
          if (i !== start + 1) rows.push(cells(at(i)));
        out.push(table(rows, inline));
        continue;
      }
      const item = /^(\s*)([-*+]|\d+[.)])\s+/.exec(line);
      if (item) {
        const [html, next] = list(lines, i, (item[1] ?? '').length);
        out.push(html);
        i = next;
        continue;
      }
      const picture = /^!\[((?:\\.|[^\]\\])*)\]\((\S+?)(?:\s+"((?:\\.|[^"\\])*)")?\)\s*$/.exec(
        line,
      );
      if (picture) {
        out.push(figure(picture[1] ?? '', picture[2] ?? '', picture[3] ?? '', options));
        i++;
        continue;
      }
      const paragraph: string[] = [];
      for (; i < lines.length && at(i).trim() && !startsBlock(at(i)); i++) paragraph.push(at(i));
      // A line that only looks like the start of something else is still text.
      if (paragraph.length === 0) paragraph.push(at(i++));
      out.push(`<p>${inline(paragraph.join('\n'))}</p>`);
    }
    return out.join('\n');
  }

  function list(lines: string[], from: number, indent: number): [string, number] {
    const ordered = /^\s*\d/.test(lines[from] ?? '');
    const items: string[] = [];
    let i = from;
    while (i < lines.length) {
      const match = /^(\s*)([-*+]|\d+[.)])(\s+)(.*)$/.exec(lines[i] ?? '');
      if (!match || (match[1] ?? '').length !== indent) break;
      if (/^\d/.test(match[2] ?? '') !== ordered) break;
      const inner = indent + (match[2] ?? '').length + (match[3] ?? ' ').length;
      const content = [match[4] ?? ''];
      for (i++; i < lines.length; i++) {
        const line = lines[i] ?? '';
        const depth = line.length - line.trimStart().length;
        if (!line.trim()) {
          // An empty line belongs to the item only if the item goes on behind it.
          const next = lines[i + 1] ?? '';
          if (!next.trim() || next.length - next.trimStart().length < inner) break;
          content.push('');
        } else if (depth >= inner) content.push(line.slice(inner));
        else if (depth === indent && /^\s*([-*+]|\d+[.)])\s/.test(line)) break;
        else if (depth > indent) content.push(line.trimStart());
        else break;
      }
      const task = /^\[([ xX])\]\s+/.exec(content[0] ?? '');
      if (task) content[0] = (content[0] ?? '').slice(task[0].length);
      const html = blocks(content);
      // A short item needs no paragraph of its own.
      const tight = content.includes('') ? html : html.replace(/^<p>([\s\S]*?)<\/p>/, '$1');
      const state = task ? ` class="task" data-done="${task[1] !== ' '}"` : '';
      items.push(`<li${state}>${tight}</li>`);
      while (i < lines.length && !(lines[i] ?? '').trim()) i++;
    }
    const tag = ordered ? 'ol' : 'ul';
    return [`<${tag}>${items.join('')}</${tag}>`, i];
  }

  const lines = withoutComments(source.replace(/\r\n/g, '\n')).split('\n');
  return { html: blocks(lines), headings };
}

/** Notes for authors stay in the file. One that is never closed hides the rest, as in HTML. */
function withoutComments(text: string): string {
  const [first = '', ...rest] = text.split('<!--');
  return first + rest.map((part) => part.split('-->').slice(1).join('-->')).join('');
}

const startsBlock = (line: string) => /^(#{1,6}\s|>|\s*```|\||\s*([-*+]|\d+[.)])\s+\S)/.test(line);

/** A row of a table. A bar inside of code or behind a backslash separates nothing. */
function cells(line: string): string[] {
  const out: string[] = [];
  let cell = '';
  let code = false;
  const text = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i] as string;
    if (c === '\\' && i + 1 < text.length) {
      cell += c + text[++i];
      continue;
    }
    if (c === '`') code = !code;
    if (c === '|' && !code) {
      out.push(cell.trim());
      cell = '';
    } else cell += c;
  }
  out.push(cell.trim());
  return out;
}

function table(rows: string[][], inline: (text: string) => string): string {
  const [head = [], ...body] = rows;
  const row = (tag: string) => (columns: string[]) =>
    `<tr>${columns.map((c) => `<${tag}>${inline(c)}</${tag}>`).join('')}</tr>`;
  const header = head.some(Boolean) ? `<thead>${row('th')(head)}</thead>` : '';
  return `<div class="table" tabindex="0"><table>${header}<tbody>${body.map(row('td')).join('')}</tbody></table></div>`;
}

function figure(alt: string, src: string, title: string, options: MarkdownOptions): string {
  const text = escapeHtml(unmark(alt));
  const credit = title ? ` <cite>${escapeHtml(unmark(title))}</cite>` : '';
  const drawing = options.drawing?.(src);
  const url = escapeHtml(options.link?.(src) ?? src);
  const picture = drawing ?? `<img src="${url}" alt="${text}" loading="lazy" decoding="async">`;
  return `<figure${drawing ? ' class="drawing"' : ''}>${picture}<figcaption>${text}${credit}</figcaption></figure>`;
}

const unmark = (text: string) => text.replace(/\\(.)/g, '$1');

/** The words of a line without its markup. */
export function strip(text: string): string {
  return unmark(
    text
      .replace(/!?\[((?:\\.|[^\]\\])*)\]\([^)]*\)/g, '$1')
      .replace(/(?<!\\)(\*\*|\*|`)/g, '')
      .replace(/(?<![\\\w])_|_(?!\w)/g, ''),
  );
}

function renderInline(text: string, options: MarkdownOptions): string {
  const kept: string[] = [];
  // Finished pieces are put aside behind a sign no text uses, so that later rules cannot touch them.
  const keep = (html: string) => `\ue000${kept.push(html) - 1}\ue000`;
  const restore = (html: string): string =>
    html.replace(/\ue000(\d+)\ue000/g, (_, n) => restore(kept[Number(n)] ?? ''));

  const marked = text
    .replace(/(`+)([\s\S]*?[^`])\1(?!`)/g, (_, _ticks, code: string) =>
      keep(`<code>${escapeHtml(code.trim())}</code>`),
    )
    .replace(/\\([\\`*_[\]<>|#+.()-])/g, (_, c: string) => keep(escapeHtml(c)))
    .replace(/<(https?:\/\/[^\s>]+)>/g, (_, url: string) => keep(anchor(url, escapeHtml(url))))
    .replace(/\[([^\]]*)\]\(([^\s)]+)(?:\s+"[^"]*")?\)/g, (_, label: string, href: string) =>
      keep(anchor(options.link?.(href) ?? href, emphasis(escapeHtml(label)))),
    );
  return restore(emphasis(escapeHtml(marked)));
}

function anchor(href: string, label: string): string {
  const away = /^https?:\/\//.test(href) ? ' rel="noopener"' : '';
  return `<a href="${escapeHtml(href)}"${away}>${label}</a>`;
}

const emphasis = (html: string) =>
  html
    .replace(/\*\*(\S(?:[\s\S]*?\S)?)\*\*/g, '<strong>$1</strong>')
    .replace(/(?<!\*)\*(\S(?:[^*]*?\S)?)\*(?!\*)/g, '<em>$1</em>')
    .replace(/(?<![\w_])_(\S(?:[^_]*?\S)?)_(?![\w_])/g, '<em>$1</em>');
