import type { Locale } from '@atlas/chronology';
import type { I18nText } from '@atlas/format';
import { createContext, useContext, useSyncExternalStore } from 'react';
import type { Atlas } from '../engine/atlas.ts';
import type { Observable } from '../engine/emitter.ts';
import { dictionaries } from './i18n.ts';

export const AtlasContext = createContext<Atlas | null>(null);

export function useAtlas(): Atlas {
  const atlas = useContext(AtlasContext);
  if (!atlas) throw new Error('useAtlas() needs an <AtlasContext>');
  return atlas;
}
export function useValue<T>(observable: Observable<T>): T {
  return useSyncExternalStore(observable.subscribe, observable.get);
}
export function useLocale() {
  const locale = useValue(useAtlas().locale);
  return {
    locale,
    t: dictionaries[locale],
    tr: (text: I18nText | undefined) => translate(text, locale),
  };
}
export function translate(text: I18nText | undefined, locale: Locale): string {
  return typeset(text?.[locale] ?? text?.en ?? '');
}

/** Keeps "8. September", "20 Kilometer" and the like on one line. */
export const typeset = (text: string) => text.replace(/(\d\.?) (?=\p{L})/gu, '$1\u00a0');
