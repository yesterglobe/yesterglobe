import type { Instant } from '@atlas/chronology';
import type { CustomRenderMethodInput, Map as MapLibre } from 'maplibre-gl';

export interface Frame {
  now: Instant;
  /** Days of history per second; 0 while time stands still. */
  speed: number;
  /** Seconds since the last frame and since the start. */
  dt: number;
  wall: number;
  zoom: number;
  /** Device pixels per CSS pixel. */
  ratio: number;
  /** Visible span of the timeline in days; decides how long an event stays in view. */
  span: number;
  still: boolean;
}

/**
 * A visual. It reads components from the data and draws them; it knows nothing about
 * other layers or about the interface. To show a new component, write one of these
 * and add it to the list in atlas.ts.
 */
export interface Layer {
  readonly id: string;
  /** Id of the style layer below which this one is drawn. */
  readonly below: string | undefined;
  visible: boolean;
  attach?(map: MapLibre, gl: WebGL2RenderingContext): void;
  /** Returns true while the layer is animating and needs another frame. */
  update(frame: Frame): boolean;
  prerender?(gl: WebGL2RenderingContext, args: CustomRenderMethodInput, frame: Frame): void;
  render?(gl: WebGL2RenderingContext, args: CustomRenderMethodInput, frame: Frame): void;
}
