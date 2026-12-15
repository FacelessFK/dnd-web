/**
 * The original Canvas 2D map drawing, behind the `MapRenderer` contract.
 *
 * Kept as the fallback for machines without WebGL and as the reference the
 * WebGL renderer is compared against. The drawing itself is unchanged from
 * when it lived inside `tactical-map.tsx`; only the ownership moved.
 */
import {
  createCellProjection,
  drawMapFrame,
  drawTerrainLayers,
} from '../tactical-map-draw';
import { getHealthColor, getTokenPalette } from '../tactical-map-render';
import type { MapDecor } from '../tactical-map-render';
import type { MapRenderer, MapRenderFrame } from './frame';

type DrawState = MapRenderFrame & { timestamp: number };

export function createCanvas2dMapRenderer(
  host: HTMLElement,
): MapRenderer | null {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');

  if (!context) {
    return null;
  }

  canvas.className = 'block';
  host.appendChild(canvas);

  let frame: MapRenderFrame | null = null;
  let sizedFor = '';
  let frameHandle = 0;

  // Continuous loop so liquids shimmer and the turn ring pulses.
  const renderFrame = (timestamp: number) => {
    frameHandle = window.requestAnimationFrame(renderFrame);

    if (!frame || frame.viewport.width === 0 || frame.viewport.height === 0) {
      return;
    }

    const devicePixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    const sizeKey = `${frame.viewport.width}x${frame.viewport.height}@${devicePixelRatio}`;

    if (sizeKey !== sizedFor) {
      sizedFor = sizeKey;
      canvas.width = Math.round(frame.viewport.width * devicePixelRatio);
      canvas.height = Math.round(frame.viewport.height * devicePixelRatio);
      canvas.style.width = `${frame.viewport.width}px`;
      canvas.style.height = `${frame.viewport.height}px`;
    }

    context.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
    drawMap(context, { ...frame, timestamp });
  };

  frameHandle = window.requestAnimationFrame(renderFrame);

  return {
    canvas,
    kind: 'canvas2d',
    setFrame(next) {
      frame = next;
    },
    destroy() {
      window.cancelAnimationFrame(frameHandle);
      canvas.remove();
    },
  };
}

function drawMap(context: CanvasRenderingContext2D, state: DrawState): void {
  const { camera, grid, viewport } = state;

  context.clearRect(0, 0, viewport.width, viewport.height);

  // Backdrop beyond the map edge.
  context.fillStyle = '#050405';
  context.fillRect(0, 0, viewport.width, viewport.height);

  const projection = createCellProjection(camera, viewport);
  const { cellScreenX, cellScreenY } = projection;

  drawTerrainLayers(context, {
    camera,
    grid,
    terrainIllumination: state.terrain.illumination,
    terrainTiles: state.terrain.tiles,
    timestamp: state.timestamp,
    viewport,
  });
  drawMovementRange(context, state, cellScreenX, cellScreenY);
  drawDecor(context, state, cellScreenX, cellScreenY);
  drawCellHighlights(context, state, cellScreenX, cellScreenY);
  drawTokens(context, state, cellScreenX, cellScreenY);
  drawLighting(context, state, cellScreenX, cellScreenY);
  drawMapFrame(context, { camera, grid }, projection);
}

function drawMovementRange(
  context: CanvasRenderingContext2D,
  state: DrawState,
  cellScreenX: (x: number) => number,
  cellScreenY: (y: number) => number,
): void {
  if (state.reachableCellKeys.size === 0) {
    return;
  }

  const scale = state.camera.scale;
  const pulse = 0.14 + Math.sin(state.timestamp * 0.003) * 0.04;

  context.fillStyle = `rgba(94, 234, 212, ${pulse})`;
  context.strokeStyle = 'rgba(94, 234, 212, 0.5)';
  context.lineWidth = Math.max(1, scale * 0.03);

  for (const key of state.reachableCellKeys) {
    const [rawX, rawY] = key.split(',');
    const x = Number(rawX);
    const y = Number(rawY);
    const left = cellScreenX(x);
    const top = cellScreenY(y);

    context.fillRect(left, top, scale, scale);

    // Outline only the boundary of the region so the interior stays readable.
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      if (state.reachableCellKeys.has(`${x + dx},${y + dy}`)) {
        continue;
      }

      context.beginPath();

      if (dx === 1) {
        context.moveTo(left + scale, top);
        context.lineTo(left + scale, top + scale);
      } else if (dx === -1) {
        context.moveTo(left, top);
        context.lineTo(left, top + scale);
      } else if (dy === 1) {
        context.moveTo(left, top + scale);
        context.lineTo(left + scale, top + scale);
      } else {
        context.moveTo(left, top);
        context.lineTo(left + scale, top);
      }

      context.stroke();
    }
  }
}

const decorPalette: Record<
  MapDecor['kind'],
  { fill: string; stroke: string; glyph: string }
> = {
  object: { fill: 'rgba(120, 84, 44, 0.85)', stroke: '#c9975a', glyph: '▩' },
  terrain: { fill: 'rgba(56, 92, 56, 0.8)', stroke: '#7fbe72', glyph: '❋' },
  spawn: { fill: 'rgba(38, 92, 128, 0.7)', stroke: '#6cc4f5', glyph: '✦' },
  transition: { fill: 'rgba(92, 56, 132, 0.8)', stroke: '#c69cf5', glyph: '⌘' },
};

function drawDecor(
  context: CanvasRenderingContext2D,
  state: DrawState,
  cellScreenX: (x: number) => number,
  cellScreenY: (y: number) => number,
): void {
  const scale = state.camera.scale;

  for (const item of state.decor) {
    const palette = decorPalette[item.kind];
    const left = cellScreenX(item.position.x) + scale * 0.1;
    const top = cellScreenY(item.position.y) + scale * 0.1;
    const width = item.footprint.width * scale - scale * 0.2;
    const height = item.footprint.height * scale - scale * 0.2;
    const radius = Math.min(scale * 0.18, 10);
    const isSelected = item.id === state.selectedSceneEntityId;

    context.save();

    if (item.hidden) {
      context.setLineDash([
        Math.max(3, scale * 0.12),
        Math.max(3, scale * 0.1),
      ]);
      context.globalAlpha = 0.6;
    }

    context.beginPath();
    roundedRect(context, left, top, width, height, radius);
    context.fillStyle = palette.fill;
    context.fill();
    context.strokeStyle = isSelected ? '#ffd67a' : palette.stroke;
    context.lineWidth = isSelected
      ? Math.max(2, scale * 0.06)
      : Math.max(1, scale * 0.03);
    context.stroke();

    if (scale > 26) {
      context.setLineDash([]);
      context.globalAlpha = item.hidden ? 0.7 : 0.95;
      context.fillStyle = palette.stroke;
      context.font = `${Math.round(scale * 0.42)}px ui-sans-serif, system-ui, sans-serif`;
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.fillText(palette.glyph, left + width / 2, top + height / 2);
    }

    context.restore();
  }
}

function drawCellHighlights(
  context: CanvasRenderingContext2D,
  state: DrawState,
  cellScreenX: (x: number) => number,
  cellScreenY: (y: number) => number,
): void {
  const scale = state.camera.scale;

  if (state.hoveredCell) {
    context.strokeStyle = 'rgba(255, 236, 190, 0.35)';
    context.lineWidth = Math.max(1, scale * 0.03);
    context.strokeRect(
      cellScreenX(state.hoveredCell.x) + 1,
      cellScreenY(state.hoveredCell.y) + 1,
      scale - 2,
      scale - 2,
    );
  }

  const left = cellScreenX(state.selectedCell.x);
  const top = cellScreenY(state.selectedCell.y);
  const corner = scale * 0.28;

  context.strokeStyle = '#ffd67a';
  context.lineWidth = Math.max(2, scale * 0.05);
  context.beginPath();
  // Corner brackets read as a reticle without hiding what is on the cell.
  context.moveTo(left, top + corner);
  context.lineTo(left, top);
  context.lineTo(left + corner, top);
  context.moveTo(left + scale - corner, top);
  context.lineTo(left + scale, top);
  context.lineTo(left + scale, top + corner);
  context.moveTo(left + scale, top + scale - corner);
  context.lineTo(left + scale, top + scale);
  context.lineTo(left + scale - corner, top + scale);
  context.moveTo(left + corner, top + scale);
  context.lineTo(left, top + scale);
  context.lineTo(left, top + scale - corner);
  context.stroke();
}

function drawTokens(
  context: CanvasRenderingContext2D,
  state: DrawState,
  cellScreenX: (x: number) => number,
  cellScreenY: (y: number) => number,
): void {
  const scale = state.camera.scale;

  for (const token of state.tokens) {
    const palette = getTokenPalette(token.kind);
    const centerX =
      cellScreenX(token.position.x) + (token.footprint.width * scale) / 2;
    const centerY =
      cellScreenY(token.position.y) + (token.footprint.height * scale) / 2;
    const radius =
      (Math.min(token.footprint.width, token.footprint.height) * scale) / 2 -
      scale * 0.12;

    if (radius <= 1) {
      continue;
    }

    context.save();

    if (token.defeated) {
      context.globalAlpha = 0.45;
    }

    // Contact shadow.
    context.fillStyle = 'rgba(0, 0, 0, 0.55)';
    context.beginPath();
    context.ellipse(
      centerX,
      centerY + radius * 0.5,
      radius * 0.95,
      radius * 0.42,
      0,
      0,
      Math.PI * 2,
    );
    context.fill();

    if (token.isCurrentTurn && !token.defeated) {
      const pulse = 0.5 + Math.sin(state.timestamp * 0.004) * 0.5;

      context.strokeStyle = `rgba(255, 208, 112, ${0.35 + pulse * 0.45})`;
      context.lineWidth = Math.max(2, scale * 0.07);
      context.beginPath();
      context.arc(
        centerX,
        centerY,
        radius + scale * 0.1 + pulse * scale * 0.05,
        0,
        Math.PI * 2,
      );
      context.stroke();
    }

    const bodyGradient = context.createRadialGradient(
      centerX - radius * 0.35,
      centerY - radius * 0.45,
      radius * 0.15,
      centerX,
      centerY,
      radius,
    );

    bodyGradient.addColorStop(0, palette.fillLight);
    bodyGradient.addColorStop(1, palette.fill);

    context.beginPath();
    context.arc(centerX, centerY, radius, 0, Math.PI * 2);
    context.fillStyle = bodyGradient;
    context.fill();

    context.strokeStyle = token.isTarget ? '#ff8a75' : palette.ring;
    context.lineWidth = Math.max(1.5, scale * 0.05);
    context.stroke();

    if (token.hp && token.hp.max > 0 && !token.defeated) {
      const ratio = Math.min(1, Math.max(0, token.hp.current / token.hp.max));

      context.beginPath();
      context.arc(
        centerX,
        centerY,
        radius + scale * 0.02,
        -Math.PI / 2,
        -Math.PI / 2 + Math.PI * 2 * ratio,
      );
      context.strokeStyle = getHealthColor(ratio);
      context.lineWidth = Math.max(2, scale * 0.055);
      context.stroke();
    }

    if (scale > 24) {
      context.fillStyle = '#f6efe4';
      context.font = `700 ${Math.round(radius * 0.85)}px ui-sans-serif, system-ui, sans-serif`;
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.fillText(token.initials, centerX, centerY + radius * 0.03);
    }

    if (token.defeated) {
      context.strokeStyle = '#f2d5d5';
      context.lineWidth = Math.max(2, scale * 0.05);
      context.beginPath();
      context.moveTo(centerX - radius * 0.55, centerY - radius * 0.55);
      context.lineTo(centerX + radius * 0.55, centerY + radius * 0.55);
      context.moveTo(centerX + radius * 0.55, centerY - radius * 0.55);
      context.lineTo(centerX - radius * 0.55, centerY + radius * 0.55);
      context.stroke();
    }

    context.restore();
  }
}

function drawLighting(
  context: CanvasRenderingContext2D,
  state: DrawState,
  cellScreenX: (x: number) => number,
  cellScreenY: (y: number) => number,
): void {
  const { viewport } = state;
  const scale = state.camera.scale;

  // Warm pool of light around whoever is acting, then a global vignette. This
  // is atmosphere only: it never hides information, since nothing is fully
  // occluded and there is no line-of-sight system behind it.
  const activeToken = state.tokens.find((token) => token.isCurrentTurn);

  if (activeToken) {
    const centerX =
      cellScreenX(activeToken.position.x) +
      (activeToken.footprint.width * scale) / 2;
    const centerY =
      cellScreenY(activeToken.position.y) +
      (activeToken.footprint.height * scale) / 2;
    const flicker = 1 + Math.sin(state.timestamp * 0.005) * 0.03;
    const lightRadius = scale * 5.5 * flicker;
    const glow = context.createRadialGradient(
      centerX,
      centerY,
      0,
      centerX,
      centerY,
      lightRadius,
    );

    glow.addColorStop(0, 'rgba(255, 196, 110, 0.16)');
    glow.addColorStop(0.55, 'rgba(255, 160, 70, 0.06)');
    glow.addColorStop(1, 'rgba(255, 150, 60, 0)');

    context.fillStyle = glow;
    context.fillRect(0, 0, viewport.width, viewport.height);
  }

  const vignette = context.createRadialGradient(
    viewport.width / 2,
    viewport.height / 2,
    Math.min(viewport.width, viewport.height) * 0.35,
    viewport.width / 2,
    viewport.height / 2,
    Math.max(viewport.width, viewport.height) * 0.75,
  );

  vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vignette.addColorStop(1, 'rgba(0, 0, 0, 0.62)');
  context.fillStyle = vignette;
  context.fillRect(0, 0, viewport.width, viewport.height);
}

function roundedRect(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const limit = Math.min(radius, width / 2, height / 2);

  context.moveTo(x + limit, y);
  context.lineTo(x + width - limit, y);
  context.quadraticCurveTo(x + width, y, x + width, y + limit);
  context.lineTo(x + width, y + height - limit);
  context.quadraticCurveTo(
    x + width,
    y + height,
    x + width - limit,
    y + height,
  );
  context.lineTo(x + limit, y + height);
  context.quadraticCurveTo(x, y + height, x, y + height - limit);
  context.lineTo(x, y + limit);
  context.quadraticCurveTo(x, y, x + limit, y);
}
