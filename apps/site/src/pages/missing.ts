import type { Locale } from '@atlas/chronology';
import type { Library } from '../library.ts';
import type { Page } from '../page.ts';
import { TEXT } from '../text.ts';

/** Nobody should end here without a way on. */
export function missingPage(library: Library, locale: Locale): Page {
  const t = TEXT[locale];
  const de = locale === 'de';
  const links = [
    [t.stories, 'stories'],
    [t.topics, 'topics'],
    [t.years, 'years'],
    [t.docs, 'docs'],
  ].map(([name, to]) => `- [${name}](/${locale}/${to})`);
  return {
    locale,
    path: `/${locale}/`,
    twin: `/${de ? 'en' : 'de'}/`,
    kind: 'list',
    title: de ? 'Seite nicht gefunden' : 'Page not found',
    description: t.tagline,
    heading: de ? 'Diese Seite gibt es nicht' : 'There is no such page',
    lead: de
      ? 'Vielleicht hat sich die Adresse geändert. Von hier geht es weiter:'
      : 'The address may have changed. From here you can go on:',
    body: links.join('\n'),
    crumbs: [],
    share: library.share([`home.${locale}`], t.tagline),
    data: [],
    thin: true,
  };
}
