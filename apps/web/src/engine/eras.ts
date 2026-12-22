import { type Instant, parseDate } from '@atlas/chronology';
import type { I18nText, Presentation } from '@atlas/format';
import { hex, mix, type Rgb, rgb } from './gl.ts';

export type EraColors = Presentation['eras'][number]['colors'];
export type EraColor = keyof EraColors;

/** The map takes on the colours of its time and blends slowly from one era to the next. */
export class Eras {
  #eras: {
    at: Instant;
    name: Presentation['eras'][number]['name'];
    colors: Record<EraColor, Rgb>;
  }[];

  constructor(presentation: Presentation) {
    this.#eras = presentation.eras.map((era) => ({
      at: parseDate(era.at).earliest,
      name: era.name,
      colors: Object.fromEntries(Object.entries(era.colors).map(([k, v]) => [k, rgb(v)])) as Record<
        EraColor,
        Rgb
      >,
    }));
  }

  /** Changes in small steps, so that the style is only touched when a difference is visible. */
  at(time: Instant): {
    key: string;
    name: I18nText;
    colors: Record<EraColor, string>;
    raw: Record<EraColor, Rgb>;
  } {
    let i = 0;
    while (i < this.#eras.length - 1 && (this.#eras[i + 1]?.at ?? 0) <= time) i++;
    const era = this.#eras[i];
    const next = this.#eras[i + 1];
    if (!era) throw new Error('presentation.json has no eras');
    // The last third of an era already leans towards the next one.
    const progress = next ? (time - era.at) / (next.at - era.at) : 0;
    const t = Math.round(Math.max(0, (progress - 0.66) / 0.34) * 20) / 20;
    const raw = Object.fromEntries(
      Object.entries(era.colors).map(([k, c]) => [
        k,
        next ? mix(c, next.colors[k as EraColor], t) : c,
      ]),
    ) as Record<EraColor, Rgb>;
    const colors = Object.fromEntries(Object.entries(raw).map(([k, c]) => [k, hex(c)])) as Record<
      EraColor,
      string
    >;
    return { key: `${i}:${t}`, name: era.name, colors, raw };
  }
}
