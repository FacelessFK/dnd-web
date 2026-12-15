'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from 'react';

import type { ActiveSceneState, ScenePosition } from '@dnd/protocol';

import { useI18n } from '../../lib/i18n';
import type { MapRenderFrame } from '../../lib/map-renderer/frame';
import { useMapRenderer } from '../../lib/map-renderer/use-map-renderer';
import {
  buildBlockedCellKeys,
  buildMapDecor,
  buildMapTokens,
  createFitCamera,
  getCameraAfterPan,
  getCameraAfterZoom,
  getReachableCells,
  getVisibleCellRange,
  screenToCell,
  toCellKey,
  worldToScreen,
  type MapCamera,
  type MapDecor,
  type MapToken,
  type ViewportSize,
} from '../../lib/tactical-map-render';
import { buildRenderedTerrain } from '../../lib/runtime-scene-view';
import type { RuntimeScene } from '../../lib/runtime-scene-view';

export type TacticalMapProps = {
  activeScene: ActiveSceneState | null;
  characterNamesByParticipant: Record<
    string,
    { name: string; hp: { current: number; max: number } } | undefined
  >;
  currentTurnCombatantId: string | null;
  currentTurnParticipantId: string | null;
  /** Feet of movement the acting token has left, or null when not moving. */
  movementBudgetFeet: number | null;
  /** Token whose movement range is previewed. */
  movingParticipantId: string | null;
  mode: 'dm' | 'player';
  onSelectCell: (cell: ScenePosition) => void;
  onSelectCombatant: (entityId: string) => void;
  onSelectSceneEntity: (entityId: string) => void;
  onSelectParticipant: (participantId: string) => void;
  ownParticipantId: string | null;
  scene: RuntimeScene | null;
  selectedCell: ScenePosition;
  selectedCombatantId: string;
  selectedSceneEntityId: string;
  targetCombatantId: string;
  targetParticipantId: string;
};

export function TacticalMap(props: TacticalMapProps) {
  const { t } = useI18n();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const rendererHostRef = useRef<HTMLDivElement | null>(null);
  const [viewport, setViewport] = useState<ViewportSize>({
    height: 0,
    width: 0,
  });
  const [camera, setCamera] = useState<MapCamera | null>(null);
  const [hoveredCell, setHoveredCell] = useState<ScenePosition | null>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    lastX: number;
    lastY: number;
    moved: boolean;
  } | null>(null);

  const grid = props.scene?.grid ?? { cellSizeFeet: 5, height: 1, width: 1 };
  const gridKey = `${props.scene?.id ?? 'none'}:${grid.width}x${grid.height}`;

  const tokens = useMemo(
    () =>
      buildMapTokens({
        activeScene: props.activeScene,
        characterNamesByParticipant: props.characterNamesByParticipant,
        currentTurnCombatantId: props.currentTurnCombatantId,
        currentTurnParticipantId: props.currentTurnParticipantId,
        ownParticipantId: props.ownParticipantId,
        scene: props.scene,
        selectedCombatantId: props.selectedCombatantId || null,
        selectedParticipantId: null,
        targetCombatantId: props.targetCombatantId || null,
        targetParticipantId: props.targetParticipantId || null,
      }),
    [
      props.activeScene,
      props.characterNamesByParticipant,
      props.currentTurnCombatantId,
      props.currentTurnParticipantId,
      props.ownParticipantId,
      props.scene,
      props.selectedCombatantId,
      props.targetCombatantId,
      props.targetParticipantId,
    ],
  );

  // Concealment is enforced on the server: `get_scene` already strips hidden
  // entities for a player, so this flag is a rendering choice for the DM's own
  // view, not the boundary that keeps secrets from players. Do not reintroduce
  // hidden entities into a player payload on the assumption that this filter
  // protects them.
  const decor = useMemo(
    () => buildMapDecor(props.scene, { includeHidden: props.mode === 'dm' }),
    [props.mode, props.scene],
  );

  const terrain = useMemo(
    () => buildRenderedTerrain(props.scene),
    [props.scene],
  );

  const movingToken = useMemo(
    () =>
      props.movingParticipantId
        ? (tokens.find(
            (token) => token.participantId === props.movingParticipantId,
          ) ?? null)
        : null,
    [props.movingParticipantId, tokens],
  );

  const reachableCellKeys = useMemo(() => {
    if (!movingToken || props.movementBudgetFeet == null || !props.scene) {
      return new Set<string>();
    }

    const blocked = buildBlockedCellKeys({
      excludeTokenId: movingToken.id,
      scene: props.scene,
      tokens,
    });

    return new Set(
      getReachableCells({
        blockedCellKeys: blocked,
        budgetFeet: props.movementBudgetFeet,
        grid: props.scene.grid,
        origin: movingToken.position,
      }).map(toCellKey),
    );
  }, [movingToken, props.movementBudgetFeet, props.scene, tokens]);

  // Measure the drawing surface so camera maths always works in real pixels.
  useEffect(() => {
    const container = containerRef.current;

    if (!container || typeof ResizeObserver === 'undefined') {
      return;
    }

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];

      if (!entry) {
        return;
      }

      setViewport({
        height: Math.max(1, Math.round(entry.contentRect.height)),
        width: Math.max(1, Math.round(entry.contentRect.width)),
      });
    });

    observer.observe(container);

    return () => observer.disconnect();
  }, []);

  // Frame the map on first measure and whenever a different map is loaded.
  useEffect(() => {
    if (viewport.width === 0 || viewport.height === 0) {
      return;
    }

    // Refitting on every camera change would fight the user's panning, so this
    // deliberately keys on the map identity and viewport size only.
    setCamera(createFitCamera(grid, viewport));
  }, [gridKey, viewport.width, viewport.height]);

  const resetView = useCallback(() => {
    if (viewport.width > 0 && viewport.height > 0) {
      setCamera(createFitCamera(grid, viewport));
    }
  }, [grid, viewport]);

  const zoomBy = useCallback(
    (delta: number) => {
      setCamera((current) =>
        current
          ? getCameraAfterZoom({
              anchor: { x: viewport.width / 2, y: viewport.height / 2 },
              camera: current,
              delta,
              grid,
              viewport,
            })
          : current,
      );
    },
    [grid, viewport],
  );

  const handleWheel = useCallback(
    (event: ReactWheelEvent<HTMLDivElement>) => {
      const container = containerRef.current;

      if (!container || !camera) {
        return;
      }

      const rect = container.getBoundingClientRect();

      setCamera(
        getCameraAfterZoom({
          anchor: {
            x: event.clientX - rect.left,
            y: event.clientY - rect.top,
          },
          camera,
          delta: -event.deltaY * 0.0015,
          grid,
          viewport,
        }),
      );
    },
    [camera, grid, viewport],
  );

  const handlePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.button !== 0 && event.button !== 1) {
        return;
      }

      dragStateRef.current = {
        lastX: event.clientX,
        lastY: event.clientY,
        moved: false,
        pointerId: event.pointerId,
      };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    [],
  );

  const handlePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const container = containerRef.current;

      if (!container || !camera) {
        return;
      }

      const rect = container.getBoundingClientRect();
      const localPoint = {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      };

      setHoveredCell(screenToCell(localPoint, camera, viewport, grid));

      const dragState = dragStateRef.current;

      if (!dragState || dragState.pointerId !== event.pointerId) {
        return;
      }

      const deltaX = event.clientX - dragState.lastX;
      const deltaY = event.clientY - dragState.lastY;

      if (Math.abs(deltaX) + Math.abs(deltaY) > 2) {
        dragState.moved = true;
      }

      dragState.lastX = event.clientX;
      dragState.lastY = event.clientY;

      setCamera((current) =>
        current
          ? getCameraAfterPan({
              camera: current,
              deltaScreenX: deltaX,
              deltaScreenY: deltaY,
              grid,
              viewport,
            })
          : current,
      );
    },
    [camera, grid, viewport],
  );

  const selectAtCell = useCallback(
    (cell: ScenePosition) => {
      props.onSelectCell(cell);

      // Clicking a token selects the thing on the cell, which is what a DM
      // expects from a map; the cell itself stays selected underneath.
      const tokenAtCell = tokens.find(
        (token) =>
          cell.x >= token.position.x &&
          cell.x < token.position.x + token.footprint.width &&
          cell.y >= token.position.y &&
          cell.y < token.position.y + token.footprint.height,
      );

      if (tokenAtCell?.entityId) {
        props.onSelectCombatant(tokenAtCell.entityId);
        return;
      }

      if (tokenAtCell?.participantId) {
        props.onSelectParticipant(tokenAtCell.participantId);
        return;
      }

      const decorAtCell = decor.find(
        (item) =>
          cell.x >= item.position.x &&
          cell.x < item.position.x + item.footprint.width &&
          cell.y >= item.position.y &&
          cell.y < item.position.y + item.footprint.height,
      );

      if (decorAtCell) {
        props.onSelectSceneEntity(decorAtCell.id);
      }
    },
    [decor, props, tokens],
  );

  const handlePointerUp = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const dragState = dragStateRef.current;

      dragStateRef.current = null;

      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }

      if (!dragState || dragState.moved || !camera) {
        return;
      }

      const container = containerRef.current;

      if (!container) {
        return;
      }

      const rect = container.getBoundingClientRect();
      const cell = screenToCell(
        { x: event.clientX - rect.left, y: event.clientY - rect.top },
        camera,
        viewport,
        grid,
      );

      if (cell) {
        selectAtCell(cell);
      }
    },
    [camera, grid, selectAtCell, viewport],
  );

  // Keyboard navigation lives on the container so the map stays operable
  // without a pointer; arrow keys walk the selected cell, +/- zoom.
  const handleKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      const deltas: Record<string, [number, number]> = {
        ArrowDown: [0, 1],
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
        ArrowUp: [0, -1],
      };
      const delta = deltas[event.key];

      if (delta) {
        event.preventDefault();
        props.onSelectCell({
          x: Math.min(
            grid.width - 1,
            Math.max(0, props.selectedCell.x + delta[0]),
          ),
          y: Math.min(
            grid.height - 1,
            Math.max(0, props.selectedCell.y + delta[1]),
          ),
        });
        return;
      }

      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        selectAtCell(props.selectedCell);
        return;
      }

      if (event.key === '+' || event.key === '=') {
        event.preventDefault();
        zoomBy(0.25);
        return;
      }

      if (event.key === '-' || event.key === '_') {
        event.preventDefault();
        zoomBy(-0.25);
        return;
      }

      if (event.key === '0') {
        event.preventDefault();
        resetView();
      }
    },
    [grid, props, resetView, selectAtCell, zoomBy],
  );

  // Everything the renderer draws, as one value. The renderer owns pixels and
  // animation; this component owns state, input and accessibility.
  const renderFrame = useMemo<MapRenderFrame | null>(
    () =>
      camera && viewport.width > 0 && viewport.height > 0
        ? {
            camera,
            decor,
            grid,
            hoveredCell,
            reachableCellKeys,
            selectedCell: props.selectedCell,
            selectedSceneEntityId: props.selectedSceneEntityId,
            terrain,
            tokens,
            viewport,
          }
        : null,
    [
      camera,
      decor,
      grid,
      hoveredCell,
      props.selectedCell,
      props.selectedSceneEntityId,
      reachableCellKeys,
      terrain,
      tokens,
      viewport,
    ],
  );
  const rendererKind = useMapRenderer(rendererHostRef, renderFrame);

  // Only cells currently on screen get an accessibility button, so a large map
  // does not create tens of thousands of DOM nodes.
  const accessibleCells = useMemo(() => {
    if (!camera || viewport.width === 0) {
      return [];
    }

    const range = getVisibleCellRange(camera, viewport, grid, 0);
    const cells: Array<{ cell: ScenePosition; left: number; top: number }> = [];

    for (let y = range.startY; y <= range.endY; y += 1) {
      for (let x = range.startX; x <= range.endX; x += 1) {
        const screen = worldToScreen({ x, y }, camera, viewport);

        cells.push({ cell: { x, y }, left: screen.x, top: screen.y });
      }
    }

    return cells;
  }, [camera, grid, viewport]);

  const zoomPercent = camera
    ? `${Math.round((camera.scale / 64) * 100)}%`
    : '100%';

  return (
    <div className="grid gap-3">
      <div
        className="relative h-[clamp(360px,58vh,720px)] w-full touch-none overflow-hidden rounded-3xl border border-amber-500/25 bg-[#0a0806] shadow-[inset_0_2px_40px_rgba(0,0,0,0.9)] focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
        data-tactical-map
        onKeyDown={handleKeyDown}
        onPointerCancel={handlePointerUp}
        onPointerDown={handlePointerDown}
        onPointerLeave={() => setHoveredCell(null)}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onWheel={handleWheel}
        ref={containerRef}
        role="application"
        aria-label={t('runtime.map.label')}
        tabIndex={0}
      >
        <div
          className="absolute inset-0"
          data-map-renderer={rendererKind ?? 'loading'}
          ref={rendererHostRef}
        />

        <div
          aria-label={t('runtime.board.gridLabel')}
          className="pointer-events-none absolute inset-0"
          role="grid"
        >
          {accessibleCells.map(({ cell, left, top }) => (
            <button
              aria-label={buildCellAriaLabel({
                cell,
                decor,
                isSelected:
                  cell.x === props.selectedCell.x &&
                  cell.y === props.selectedCell.y,
                labels: {
                  movementTarget: t('runtime.board.badge.move'),
                  selected: t('runtime.board.badge.selected'),
                  target: t('runtime.board.badge.target'),
                  turn: t('runtime.board.badge.turn'),
                },
                reachableCellKeys,
                tokens,
              })}
              className="pointer-events-auto absolute opacity-0 focus:opacity-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-200"
              key={toCellKey(cell)}
              onClick={() => selectAtCell(cell)}
              style={{
                height: `${camera?.scale ?? 0}px`,
                left: `${left}px`,
                top: `${top}px`,
                width: `${camera?.scale ?? 0}px`,
              }}
              tabIndex={-1}
              type="button"
            />
          ))}
        </div>

        <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-3 p-3">
          <div className="rounded-xl border border-amber-500/20 bg-black/60 px-3 py-1.5 backdrop-blur-sm">
            <p className="text-[11px] font-black uppercase tracking-wider text-amber-200/90">
              {props.scene?.name ?? t('runtime.map.noScene')}
            </p>
            <p className="text-[11px] text-amber-100/50">
              {t('runtime.map.gridSummary', {
                height: String(grid.height),
                width: String(grid.width),
              })}
            </p>
          </div>

          <div className="pointer-events-auto flex items-center gap-1 rounded-xl border border-amber-500/20 bg-black/60 p-1 backdrop-blur-sm">
            <button
              aria-label={t('runtime.board.zoomOut')}
              className={mapControlClassName}
              onClick={() => zoomBy(-0.25)}
              title={t('runtime.board.zoomOut')}
              type="button"
            >
              −
            </button>
            <span className="min-w-14 text-center text-[11px] font-bold text-amber-100">
              {zoomPercent}
            </span>
            <button
              aria-label={t('runtime.board.zoomIn')}
              className={mapControlClassName}
              onClick={() => zoomBy(0.25)}
              title={t('runtime.board.zoomIn')}
              type="button"
            >
              +
            </button>
            <button
              aria-label={t('runtime.board.resetView')}
              className={`${mapControlClassName} px-2`}
              onClick={resetView}
              title={t('runtime.board.resetView')}
              type="button"
            >
              {t('runtime.map.fit')}
            </button>
          </div>
        </div>

        <div className="pointer-events-none absolute bottom-0 left-0 p-3">
          <p className="rounded-lg border border-amber-500/15 bg-black/60 px-2.5 py-1 text-[11px] text-amber-100/60 backdrop-blur-sm">
            {hoveredCell
              ? t('runtime.map.cursor', {
                  x: String(hoveredCell.x),
                  y: String(hoveredCell.y),
                })
              : t('runtime.map.hint')}
          </p>
        </div>
      </div>
    </div>
  );
}

const mapControlClassName =
  'flex h-7 min-w-7 items-center justify-center rounded-lg border border-amber-400/25 bg-black/40 text-xs font-black text-amber-100 transition hover:border-amber-200 hover:bg-amber-300/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-200';

function buildCellAriaLabel(params: {
  cell: ScenePosition;
  decor: MapDecor[];
  isSelected: boolean;
  labels: {
    movementTarget: string;
    selected: string;
    target: string;
    turn: string;
  };
  reachableCellKeys: ReadonlySet<string>;
  tokens: MapToken[];
}): string {
  const parts: string[] = [`Cell ${params.cell.x}, ${params.cell.y}`];
  const token = params.tokens.find(
    (candidate) =>
      candidate.position.x === params.cell.x &&
      candidate.position.y === params.cell.y,
  );

  if (token) {
    parts.push(token.name);

    if (token.isCurrentTurn) {
      parts.push(params.labels.turn);
    }

    if (token.isTarget) {
      parts.push(params.labels.target);
    }
  }

  const decorItem = params.decor.find(
    (candidate) =>
      candidate.position.x === params.cell.x &&
      candidate.position.y === params.cell.y,
  );

  if (decorItem) {
    parts.push(decorItem.name);
  }

  if (params.isSelected) {
    parts.push(params.labels.selected);
  }

  if (params.reachableCellKeys.has(toCellKey(params.cell))) {
    parts.push(params.labels.movementTarget);
  }

  return parts.join(', ');
}
