/**
 * WebGL map renderer (PixiJS), behind the `MapRenderer` contract.
 *
 * Static terrain is built once per terrain payload and moved by the camera as
 * a whole; only tokens, highlights and effects change per frame. Everything it
 * draws comes from the frame - it holds no game state of its own beyond the
 * presentation state needed to animate between two frames.
 */
import { Application, Container, Graphics, Sprite, Text } from 'pixi.js';

import type { MapDecor } from '../tactical-map-render';
import type { MapRenderer, MapRenderFrame } from './frame';
import { createMapTextures, type MapTextures } from './pixi-textures';
import { PixiTerrainLayer } from './pixi-terrain-layer';
import { PixiTokenLayer } from './pixi-token-layer';
import { TILE_PX } from './tile-painter';

const BACKDROP = 0x050405;
const SELECTION = 0xffd67a;
const RANGE = 0x5eead4;

const decorPalette: Record<
  MapDecor['kind'],
  { fill: number; stroke: number; glyph: string }
> = {
  object: { fill: 0x78542c, glyph: '▩', stroke: 0xc9975a },
  spawn: { fill: 0x265c80, glyph: '✦', stroke: 0x6cc4f5 },
  terrain: { fill: 0x385c38, glyph: '❋', stroke: 0x7fbe72 },
  transition: { fill: 0x5c3884, glyph: '⌘', stroke: 0xc69cf5 },
};

export async function createPixiMapRenderer(
  host: HTMLElement,
): Promise<MapRenderer | null> {
  const app = new Application();

  try {
    await app.init({
      antialias: true,
      autoDensity: true,
      backgroundColor: BACKDROP,
      height: Math.max(1, host.clientHeight),
      preference: 'webgl',
      // Browser smokes fingerprint the board with `toDataURL()`, which reads
      // an empty buffer from WebGL unless the drawing buffer is preserved.
      preserveDrawingBuffer: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      width: Math.max(1, host.clientWidth),
    });
  } catch {
    app.destroy();
    return null;
  }

  let textures: MapTextures;

  try {
    textures = createMapTextures();
  } catch {
    app.destroy(true);
    return null;
  }

  const canvas = app.canvas as HTMLCanvasElement;

  canvas.className = 'block';
  host.appendChild(canvas);

  const world = new Container();
  const terrain = new PixiTerrainLayer(textures);
  const tokens = new PixiTokenLayer(textures);
  const lights = new Container();
  const range = new Graphics();
  const decor = new Container();
  const highlights = new Graphics();
  const turnLight = new Sprite(textures.light);
  const vignette = new Sprite(textures.vignette);

  lights.blendMode = 'add';
  turnLight.anchor.set(0.5);
  turnLight.tint = 0xffb060;
  turnLight.width = TILE_PX * 11;
  turnLight.height = TILE_PX * 11;
  lights.addChild(terrain.glow, turnLight);

  world.addChild(
    terrain.ground,
    lights,
    terrain.fog,
    terrain.gridLines,
    terrain.frame,
    range,
    decor,
    highlights,
    tokens.root,
    tokens.effects,
  );
  app.stage.addChild(world, vignette);
  // The fog blur works on a fixed, screen-sized region. Left to measure its
  // own bounds, its working textures would be resized - and reallocated - on
  // every pan, which showed up as 100ms+ frame spikes in the benchmark.
  terrain.fog.filterArea = app.screen;

  let frame: MapRenderFrame | null = null;
  let builtTerrain: MapRenderFrame['terrain'] | null = null;
  let builtGridKey = '';
  let builtDecor: MapDecor[] | null = null;
  let builtSelectedEntity = '';
  let builtRange: ReadonlySet<string> | null = null;

  const applyFrame = (next: MapRenderFrame) => {
    const now = performance.now();
    const { width, height } = next.viewport;

    if (
      width > 0 &&
      height > 0 &&
      (app.screen.width !== width || app.screen.height !== height)
    ) {
      app.renderer.resize(width, height);
    }

    vignette.width = width;
    vignette.height = height;

    const gridKey = `${next.grid.width}x${next.grid.height}`;

    if (next.terrain !== builtTerrain || gridKey !== builtGridKey) {
      builtTerrain = next.terrain;
      builtGridKey = gridKey;
      terrain.build(next.terrain, next.grid);
    }

    if (
      next.decor !== builtDecor ||
      next.selectedSceneEntityId !== builtSelectedEntity
    ) {
      builtDecor = next.decor;
      builtSelectedEntity = next.selectedSceneEntityId;
      drawDecor(decor, next.decor, next.selectedSceneEntityId);
    }

    if (next.reachableCellKeys !== builtRange) {
      builtRange = next.reachableCellKeys;
      drawRange(range, next.reachableCellKeys);
    }

    drawHighlights(highlights, next);
    tokens.sync(next.tokens, now);

    const worldScale = next.camera.scale / TILE_PX;

    world.scale.set(worldScale);
    world.position.set(
      width / 2 - next.camera.centerX * next.camera.scale,
      height / 2 - next.camera.centerY * next.camera.scale,
    );
  };

  app.ticker.add(() => {
    if (!frame) {
      return;
    }

    const now = performance.now();

    terrain.tick(now, frame.camera.scale);
    tokens.tick(now);
    range.alpha = 0.75 + Math.sin(now * 0.003) * 0.25;

    const center = tokens.currentTurnCenter(now);

    turnLight.visible = center !== null;

    if (center) {
      const flicker = 1 + Math.sin(now * 0.005) * 0.03;

      turnLight.position.set(center.x, center.y);
      turnLight.width = TILE_PX * 11 * flicker;
      turnLight.height = TILE_PX * 11 * flicker;
      turnLight.alpha = 0.22;
    }
  });

  return {
    canvas,
    kind: 'pixi',
    setFrame(next) {
      frame = next;
      applyFrame(next);
    },
    destroy() {
      terrain.destroy();
      tokens.destroy();
      app.destroy({ removeView: true }, { children: true });
      textures.destroy();
    },
  };
}

function drawRange(graphics: Graphics, keys: ReadonlySet<string>): void {
  graphics.clear();

  if (keys.size === 0) {
    return;
  }

  for (const key of keys) {
    const [rawX, rawY] = key.split(',');

    graphics.rect(
      Number(rawX) * TILE_PX,
      Number(rawY) * TILE_PX,
      TILE_PX,
      TILE_PX,
    );
  }

  graphics.fill({ alpha: 0.16, color: RANGE });

  // Outline only the region boundary so its interior stays readable.
  for (const key of keys) {
    const [rawX, rawY] = key.split(',');
    const x = Number(rawX);
    const y = Number(rawY);
    const left = x * TILE_PX;
    const top = y * TILE_PX;

    if (!keys.has(`${x + 1},${y}`))
      graphics
        .moveTo(left + TILE_PX, top)
        .lineTo(left + TILE_PX, top + TILE_PX);
    if (!keys.has(`${x - 1},${y}`))
      graphics.moveTo(left, top).lineTo(left, top + TILE_PX);
    if (!keys.has(`${x},${y + 1}`))
      graphics
        .moveTo(left, top + TILE_PX)
        .lineTo(left + TILE_PX, top + TILE_PX);
    if (!keys.has(`${x},${y - 1}`))
      graphics.moveTo(left, top).lineTo(left + TILE_PX, top);
  }

  graphics.stroke({ alpha: 0.6, color: RANGE, width: TILE_PX * 0.035 });
}

function drawDecor(
  container: Container,
  items: MapDecor[],
  selectedId: string,
): void {
  container.removeChildren().forEach((child) => child.destroy());

  for (const item of items) {
    const palette = decorPalette[item.kind];
    const inset = TILE_PX * 0.1;
    const left = item.position.x * TILE_PX + inset;
    const top = item.position.y * TILE_PX + inset;
    const width = item.footprint.width * TILE_PX - inset * 2;
    const height = item.footprint.height * TILE_PX - inset * 2;
    const isSelected = item.id === selectedId;
    const shape = new Graphics()
      .roundRect(left, top, width, height, TILE_PX * 0.16)
      .fill({ alpha: 0.85, color: palette.fill })
      .stroke({
        color: isSelected ? SELECTION : palette.stroke,
        width: TILE_PX * (isSelected ? 0.06 : 0.03),
      });
    const glyph = new Text({
      style: {
        fill: palette.stroke,
        fontFamily: 'ui-sans-serif, system-ui, sans-serif',
        fontSize: TILE_PX * 0.42,
      },
      text: palette.glyph,
    });

    glyph.anchor.set(0.5);
    glyph.resolution = 2;
    glyph.position.set(left + width / 2, top + height / 2);

    if (item.hidden) {
      // A GM-only view of a concealed prop: drawn ghosted, never for players
      // (a player's payload does not contain it at all).
      shape.alpha = 0.55;
      glyph.alpha = 0.65;
    }

    container.addChild(shape, glyph);
  }
}

function drawHighlights(graphics: Graphics, frame: MapRenderFrame): void {
  graphics.clear();

  if (frame.hoveredCell) {
    graphics
      .rect(
        frame.hoveredCell.x * TILE_PX + 2,
        frame.hoveredCell.y * TILE_PX + 2,
        TILE_PX - 4,
        TILE_PX - 4,
      )
      .stroke({ alpha: 0.35, color: 0xffecbe, width: TILE_PX * 0.03 });
  }

  // Corner brackets read as a reticle without hiding what is on the cell.
  const left = frame.selectedCell.x * TILE_PX;
  const top = frame.selectedCell.y * TILE_PX;
  const corner = TILE_PX * 0.28;
  const right = left + TILE_PX;
  const bottom = top + TILE_PX;

  graphics
    .moveTo(left, top + corner)
    .lineTo(left, top)
    .lineTo(left + corner, top)
    .moveTo(right - corner, top)
    .lineTo(right, top)
    .lineTo(right, top + corner)
    .moveTo(right, bottom - corner)
    .lineTo(right, bottom)
    .lineTo(right - corner, bottom)
    .moveTo(left + corner, bottom)
    .lineTo(left, bottom)
    .lineTo(left, bottom - corner)
    .stroke({ color: SELECTION, width: TILE_PX * 0.05 });
}
