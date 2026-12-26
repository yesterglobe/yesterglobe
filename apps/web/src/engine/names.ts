import { type Camera, project } from './camera.ts';
import type { Vec } from './vector.ts';

export interface Name {
  id: string;
  text: string;
  /** Decides how it looks, see `.voyage span` in style.css. */
  kind: string;
  at: Vec;
  /** Pixels above the place. */
  lift: number;
}

/** Writes names over a picture. The first ones in the list win where there is no room for all. */
export class Names {
  readonly #parent: HTMLElement;
  readonly #elements = new Map<string, HTMLElement>();

  constructor(parent: HTMLElement) {
    this.#parent = parent;
  }

  draw(names: Name[], camera: Camera, [width, height]: [number, number], opacity: number): void {
    const taken: [number, number, number, number][] = [];
    const shown = new Set<string>();
    for (const { id, text, kind, at, lift } of names) {
      const { x, y, ahead } = project(camera, at);
      if (ahead <= 0 || Math.abs(x) > 1.02 || Math.abs(y) > 1.02) continue;
      const px = ((x + 1) / 2) * width;
      const py = ((1 - y) / 2) * height - lift;
      const half = text.length * 3.7 + 8;
      const box: [number, number, number, number] = [px - half, py - 9, px + half, py + 9];
      if (taken.some((o) => box[0] < o[2] && box[2] > o[0] && box[1] < o[3] && box[3] > o[1]))
        continue;
      taken.push(box);
      shown.add(id);
      let element = this.#elements.get(id);
      if (!element) {
        element = document.createElement('span');
        element.dataset.kind = kind;
        this.#parent.append(element);
        this.#elements.set(id, element);
      }
      if (element.textContent !== text) element.textContent = text;
      element.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px) translate(-50%, -50%)`;
      element.style.opacity = opacity.toFixed(2);
    }
    for (const [id, element] of this.#elements) if (!shown.has(id)) element.style.opacity = '0';
  }
}
