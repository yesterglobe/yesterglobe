/** What the visitor changes about a shot by hand: turns it, tilts it, comes closer. */
export class Hand {
  yaw = 0;
  pitch = 0;
  zoom = 1;
  /** Whether the shot may go back to where it was. */
  rest = true;
  readonly #pointers = new Map<number, [number, number]>();

  constructor(element: HTMLElement) {
    const pointers = this.#pointers;
    element.addEventListener('pointerdown', (event) => {
      element.setPointerCapture(event.pointerId);
      pointers.set(event.pointerId, [event.clientX, event.clientY]);
      this.rest = false;
    });
    element.addEventListener('pointermove', (event) => {
      const before = pointers.get(event.pointerId);
      if (!before) return;
      const now: [number, number] = [event.clientX, event.clientY];
      const other = [...pointers].find(([id]) => id !== event.pointerId)?.[1];
      if (other) {
        const spread = (a: [number, number]) => Math.hypot(a[0] - other[0], a[1] - other[1]);
        this.#closer(spread(before) / Math.max(1, spread(now)));
      } else {
        this.yaw -= (now[0] - before[0]) * 0.0052;
        this.pitch += (now[1] - before[1]) * 0.0042;
        this.pitch = Math.max(-1.6, Math.min(1.6, this.pitch));
      }
      pointers.set(event.pointerId, now);
    });
    const end = (event: PointerEvent) => pointers.delete(event.pointerId);
    element.addEventListener('pointerup', end);
    element.addEventListener('pointercancel', end);
    element.addEventListener(
      'wheel',
      (event) => {
        event.preventDefault();
        this.rest = false;
        const lines = event.deltaMode === 1 ? 16 : 1;
        this.#closer(Math.exp(Math.max(-60, Math.min(60, event.deltaY * lines)) * 0.0032));
      },
      { passive: false },
    );
  }

  /** Something touches the picture right now. */
  get busy(): boolean {
    return this.#pointers.size > 0;
  }
  get idle(): boolean {
    return this.yaw === 0 && this.pitch === 0 && this.zoom === 1;
  }

  /** Forgets everything at once. */
  reset(): void {
    this.yaw = 0;
    this.pitch = 0;
    this.zoom = 1;
    this.rest = true;
  }
  /** Goes back gently, once it may. */
  settle(dt: number): void {
    if (!this.rest) return;
    const k = Math.exp(-dt * 3.4);
    this.yaw *= k;
    this.pitch *= k;
    this.zoom **= k;
  }
  #closer(factor: number): void {
    this.zoom = Math.max(0.12, Math.min(40, this.zoom * factor));
  }
}
