/**
 * The seam between the tactical map component and whatever draws it.
 *
 * `TacticalMap` owns React state, pointers, keyboard, camera maths and the
 * accessibility overlay. A `MapRenderer` owns pixels and nothing else: it is
 * handed a complete `MapRenderFrame` whenever something visible changes and
 * decides for itself how to animate between frames.
 *
 * Every field is already-derived, already-projected render input. A renderer
 * never reads the scene payload, never decides visibility, and never reaches
 * back into the session: what the server did not send cannot be drawn, because
 * it is not in the frame.
 */
import type {
  GridDefinition,
  SceneCellIllumination,
  ScenePosition,
  SceneTerrainTile,
} from '@dnd/protocol';

import type {
  MapCamera,
  MapDecor,
  MapToken,
  ViewportSize,
} from '../tactical-map-render';

export type MapRenderTerrain = {
  /** Row-major; `null` is a cell this viewer has not been told about. */
  tiles: (SceneTerrainTile | null)[];
  /** Row-major, parallel to `tiles`. */
  illumination: SceneCellIllumination[];
};

export type MapRenderFrame = {
  camera: MapCamera;
  decor: MapDecor[];
  grid: GridDefinition;
  hoveredCell: ScenePosition | null;
  reachableCellKeys: ReadonlySet<string>;
  selectedCell: ScenePosition;
  selectedSceneEntityId: string;
  /**
   * Compared by reference: the component memoizes it, so a renderer may skip
   * rebuilding static terrain when the same object arrives again.
   */
  terrain: MapRenderTerrain;
  tokens: MapToken[];
  viewport: ViewportSize;
};

export type MapRenderer = {
  readonly kind: MapRendererKind;
  /** The element the renderer draws into, already attached to its host. */
  readonly canvas: HTMLCanvasElement;
  /** Latest frame to show. Cheap to call on every React render. */
  setFrame(frame: MapRenderFrame): void;
  destroy(): void;
};

export type MapRendererKind = 'canvas2d' | 'pixi';

/**
 * Which renderer a page asked for.
 *
 * WebGL is the default. `?renderer=canvas` keeps the original Canvas 2D
 * drawing available for comparison and for machines without WebGL; anything
 * else, including no parameter, means WebGL. A WebGL failure at runtime falls
 * back to Canvas 2D regardless of what was asked for.
 */
export function resolveRequestedRendererKind(search: string): MapRendererKind {
  const value = new URLSearchParams(search).get('renderer');

  return value === 'canvas' || value === 'canvas2d' ? 'canvas2d' : 'pixi';
}
