declare module 'polylabel' {
  /** Pole of inaccessibility: the inner point farthest from the outline. */
  export default function polylabel(
    polygon: number[][][],
    precision?: number,
  ): [number, number] & { distance: number };
}
