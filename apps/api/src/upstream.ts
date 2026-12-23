import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Shelf } from './shelf.ts';

const USER_AGENT = 'yesterglobe/0.1 (open source history atlas)';

export interface Picture {
  /** File name on Wikimedia Commons. */
  file: string;
  credit: string;
  license: string;
}
export interface Article {
  title: string;
  extract: string;
  url: string;
  license: 'CC BY-SA 4.0';
  picture: Picture | null;
}

const FREE = /^(public domain|pd|cc0|cc by(-sa)?[ -]?\d|no restrictions)/i;

/**
 * The only place that talks to other servers. Visitors never contact them directly,
 * which keeps their addresses private, and everything is fetched once and then kept, until
 * the shelf is full.
 */
export class Upstream {
  #folder: string;
  #shelf: Shelf;
  #running = new Map<string, Promise<string | null>>();
  /** Until when we leave a service alone, by the folder its files go to. */
  #paused = new Map<string, number>();

  constructor(folder: string, limit = Number.POSITIVE_INFINITY) {
    this.#folder = folder;
    this.#shelf = new Shelf(folder, limit);
  }

  /** Elevation from Mapzen's Terrain Tiles on the AWS Open Data registry. */
  relief(z: number, x: number, y: number): Promise<string | null> {
    return this.#fetch(
      path.join('relief', String(z), `${x}-${y}.png`),
      `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`,
      'image/png',
    );
  }

  picture(name: string, width: number): Promise<string | null> {
    const key = createHash('sha256').update(name).digest('hex').slice(0, 24);
    // Wikimedia only renders a few fixed widths.
    const step = [330, 500, 960, 1280].find((w) => w >= width) ?? 1280;
    return this.#fetch(
      path.join('pictures', `${key}-${step}.img`),
      `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(name)}?width=${step}`,
      'image/',
    );
  }

  async article(lang: 'de' | 'en', title: string): Promise<Article | null> {
    const key = createHash('sha256').update(title).digest('hex').slice(0, 24);
    const page = encodeURIComponent(title.replaceAll(' ', '_'));
    const file = await this.#fetch(
      path.join('articles', `${lang}-${key}.json`),
      `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${page}`,
      'application/json',
    );
    if (!file) return null;
    const data = JSON.parse(await readFile(file, 'utf8')) as { title: string; extract: string };
    return {
      title: data.title,
      extract: data.extract,
      url: `https://${lang}.wikipedia.org/wiki/${page}`,
      license: 'CC BY-SA 4.0',
      picture: await this.#leadPicture(lang, title),
    };
  }

  /** The lead picture of an article, but only if it is on Commons under a free licence. */
  async #leadPicture(lang: string, title: string): Promise<Picture | null> {
    const page = await this.#query<{ pageimage?: string }>(`https://${lang}.wikipedia.org`, {
      prop: 'pageimages',
      piprop: 'name',
      pilicense: 'free',
      redirects: '1',
      titles: title,
    });
    const file = page?.pageimage?.replaceAll('_', ' ');
    // Icons and maps in SVG are decoration, not a view of the event.
    if (!file || /\.svg$/i.test(file)) return null;
    type Info = { imageinfo?: { extmetadata?: Record<string, { value: string }> }[] };
    const info = await this.#query<Info>('https://commons.wikimedia.org', {
      prop: 'imageinfo',
      iiprop: 'extmetadata',
      iiextmetadatafilter: 'Artist|LicenseShortName',
      titles: `File:${file}`,
    });
    const meta = info?.imageinfo?.[0]?.extmetadata;
    const license = meta?.LicenseShortName?.value ?? '';
    if (!FREE.test(license)) return null;
    return { file, credit: plainText(meta?.Artist?.value ?? '') || 'Wikimedia Commons', license };
  }

  async #query<T>(host: string, params: Record<string, string>): Promise<T | null> {
    const url = `${host}/w/api.php?${new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', ...params })}`;
    const key = createHash('sha256').update(url).digest('hex').slice(0, 24);
    const file = await this.#fetch(path.join('queries', `${key}.json`), url, 'application/json');
    if (!file) return null;
    const body = JSON.parse(await readFile(file, 'utf8')) as { query?: { pages?: T[] } };
    return body.query?.pages?.[0] ?? null;
  }

  /** Concurrent requests for the same file share one download. */
  #fetch(name: string, url: string, type: string): Promise<string | null> {
    const file = path.join(this.#folder, name);
    if (existsSync(file)) {
      this.#shelf.touch(file);
      return Promise.resolve(file);
    }
    const running = this.#running.get(file);
    if (running) return running;
    const [service = name] = name.split(path.sep);
    // Whoever keeps asking during a pause is locked out for longer.
    if (Date.now() < (this.#paused.get(service) ?? 0)) return Promise.resolve(null);
    const job = this.#download(service, file, url, type).finally(() => this.#running.delete(file));
    this.#running.set(file, job);
    return job;
  }

  async #download(
    service: string,
    file: string,
    url: string,
    type: string,
  ): Promise<string | null> {
    try {
      const response = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(20_000),
      });
      if (!response.ok || !response.headers.get('content-type')?.startsWith(type)) {
        console.warn(`upstream ${response.status} ${url}`);
        if (response.status === 429 || response.status === 503) {
          this.#paused.set(service, Date.now() + pauseOf(response.headers.get('retry-after')));
        }
        return null;
      }
      const bytes = new Uint8Array(await response.arrayBuffer());
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(`${file}.part`, bytes);
      await rename(`${file}.part`, file);
      this.#shelf.put(file, bytes.length);
      return file;
    } catch (error) {
      console.warn(`upstream ${error instanceof Error ? error.message : error} ${url}`);
      return null;
    }
  }
}

/** How long a server wants to be left alone, in milliseconds. It names seconds or a date. */
export function pauseOf(header: string | null): number {
  const seconds = /^\d+$/.test(header ?? '')
    ? Number(header)
    : (Date.parse(header ?? '') - Date.now()) / 1000;
  // Without a time we wait a minute. More than an hour would be a mistake on the other side.
  return (seconds > 0 ? Math.min(seconds, 3600) : 60) * 1000;
}

/** The words of a snippet of HTML, short enough for a credit line. */
export function plainText(html: string): string {
  const text = html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    // Last, so that an escaped "&amp;quot;" stays the text it was.
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > 90 ? `${text.slice(0, 88)} …` : text;
}
