/**
 * Every texture the WebGL map needs, painted once and packed into atlases so
 * the whole terrain layer batches into a handful of draw calls.
 */
import { Rectangle, Texture } from 'pixi.js';
import type { SceneTerrainTile } from '@dnd/protocol';

import type { MapArt } from './pixi-art';

import { getTileStyle, getTokenPalette } from '../tactical-map-render';
import type { MapTokenKind } from '../tactical-map-render';
import {
  LIQUID_FRAMES,
  PAINTED_TILES,
  TILE_PX,
  TILE_VARIANTS,
  paintLiquidFrame,
  paintRadialLight,
  paintRaisedFace,
  paintTileVariant,
} from './tile-painter';

export type MapTextures = {
  floor(tile: SceneTerrainTile, variant: number): Texture;
  raisedFace(tile: SceneTerrainTile, variant: number): Texture;
  liquid(tile: SceneTerrainTile, frame: number): Texture | null;
  readonly wallShadow: Texture;
  readonly light: Texture;
  readonly vignette: Texture;
  token(kind: MapTokenKind): Texture;
  destroy(): void;
};

const LIQUID_TILES: SceneTerrainTile[] = PAINTED_TILES.filter(
  (tile) => getTileStyle(tile).liquid,
);
const RAISED_TILES: SceneTerrainTile[] = PAINTED_TILES.filter(
  (tile) => getTileStyle(tile).raised,
);

function createCanvas(width: number, height: number) {
  const canvas = document.createElement('canvas');

  canvas.width = width;
  canvas.height = height;

  const context = canvas.getContext('2d', { willReadFrequently: true });

  if (!context) {
    throw new Error('2D canvas unavailable for texture painting');
  }

  return { canvas, context };
}

/**
 * Paints `count` cells into one atlas and returns a lookup of sub-textures.
 * A one-pixel gutter is left around every cell and filled with its own edge,
 * so linear filtering at a tile boundary never samples the neighbouring tile.
 */
function buildAtlas(
  count: number,
  paint: (context: CanvasRenderingContext2D, index: number) => void,
): { source: Texture; frames: Texture[] } {
  const stride = TILE_PX + 2;
  const columns = Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / columns);
  const atlas = createCanvas(columns * stride, rows * stride);
  const scratch = createCanvas(TILE_PX, TILE_PX);

  for (let index = 0; index < count; index += 1) {
    const x = (index % columns) * stride;
    const y = Math.floor(index / columns) * stride;

    scratch.context.clearRect(0, 0, TILE_PX, TILE_PX);
    paint(scratch.context, index);
    // Gutter: stretch the tile one pixel outward on every side.
    atlas.context.drawImage(scratch.canvas, x, y, stride, stride);
    atlas.context.clearRect(x + 1, y + 1, TILE_PX, TILE_PX);
    atlas.context.drawImage(scratch.canvas, x + 1, y + 1);
  }

  const source = Texture.from(atlas.canvas);

  source.source.scaleMode = 'linear';

  const frames = Array.from({ length: count }, (_, index) => {
    const x = (index % columns) * stride + 1;
    const y = Math.floor(index / columns) * stride + 1;

    return new Texture({
      frame: new Rectangle(x, y, TILE_PX, TILE_PX),
      source: source.source,
    });
  });

  return { frames, source };
}

function canvasTexture(
  width: number,
  height: number,
  paint: (context: CanvasRenderingContext2D) => void,
): Texture {
  const { canvas, context } = createCanvas(width, height);

  paint(context);

  return Texture.from(canvas);
}

function paintToken(context: CanvasRenderingContext2D, kind: MapTokenKind) {
  const palette = getTokenPalette(kind);
  const size = TILE_PX;
  const center = size / 2;
  const radius = size / 2 - 4;
  const body = context.createRadialGradient(
    center - radius * 0.35,
    center - radius * 0.45,
    radius * 0.1,
    center,
    center,
    radius,
  );

  body.addColorStop(0, palette.fillLight);
  body.addColorStop(0.75, palette.fill);
  body.addColorStop(1, '#0b0a0c');
  context.fillStyle = body;
  context.beginPath();
  context.arc(center, center, radius, 0, Math.PI * 2);
  context.fill();

  // Specular rim on the upper-left, as if lit from the table lamp.
  context.strokeStyle = 'rgba(255, 255, 255, 0.35)';
  context.lineWidth = 3;
  context.beginPath();
  context.arc(center, center, radius - 4, Math.PI * 1.05, Math.PI * 1.6);
  context.stroke();
}

/**
 * Painted art from the manifest wins wherever it exists; the procedural
 * atlases fill every slot it does not cover.
 */
export function createMapTextures(art: MapArt | null = null): MapTextures {
  const floors = buildAtlas(PAINTED_TILES.length * TILE_VARIANTS, (ctx, i) =>
    paintTileVariant(
      ctx,
      PAINTED_TILES[Math.floor(i / TILE_VARIANTS)]!,
      i % TILE_VARIANTS,
    ),
  );
  const faces = buildAtlas(RAISED_TILES.length * TILE_VARIANTS, (ctx, i) =>
    paintRaisedFace(
      ctx,
      RAISED_TILES[Math.floor(i / TILE_VARIANTS)]!,
      i % TILE_VARIANTS,
    ),
  );
  const liquids = buildAtlas(LIQUID_TILES.length * LIQUID_FRAMES, (ctx, i) =>
    paintLiquidFrame(
      ctx,
      LIQUID_TILES[Math.floor(i / LIQUID_FRAMES)]!,
      i % LIQUID_FRAMES,
    ),
  );

  const wallShadow = canvasTexture(4, 64, (context) => {
    const gradient = context.createLinearGradient(0, 0, 0, 64);

    gradient.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
    gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
    context.fillStyle = gradient;
    context.fillRect(0, 0, 4, 64);
  });
  const light = canvasTexture(256, 256, (context) =>
    paintRadialLight(context, 256),
  );
  const vignette = canvasTexture(512, 512, (context) => {
    const gradient = context.createRadialGradient(256, 256, 150, 256, 256, 380);

    gradient.addColorStop(0, 'rgba(0, 0, 0, 0)');
    gradient.addColorStop(1, 'rgba(0, 0, 0, 0.7)');
    context.fillStyle = gradient;
    context.fillRect(0, 0, 512, 512);
  });
  const tokens = new Map<MapTokenKind, Texture>();
  const owned = [
    floors.source,
    faces.source,
    liquids.source,
    wallShadow,
    light,
    vignette,
  ];

  return {
    floor(tile, variant) {
      const painted = art?.tile(tile, variant);

      if (painted) {
        return painted;
      }

      const index = Math.max(0, PAINTED_TILES.indexOf(tile));

      return floors.frames[index * TILE_VARIANTS + (variant % TILE_VARIANTS)]!;
    },
    raisedFace(tile, variant) {
      const painted = art?.tileTop(tile, variant);

      if (painted) {
        return painted;
      }

      const index = Math.max(0, RAISED_TILES.indexOf(tile));

      return faces.frames[index * TILE_VARIANTS + (variant % TILE_VARIANTS)]!;
    },
    liquid(tile, frame) {
      const index = LIQUID_TILES.indexOf(tile);

      return index < 0
        ? null
        : liquids.frames[index * LIQUID_FRAMES + (frame % LIQUID_FRAMES)]!;
    },
    light,
    token(kind) {
      let texture = tokens.get(kind);

      if (!texture) {
        texture = canvasTexture(TILE_PX, TILE_PX, (context) =>
          paintToken(context, kind),
        );
        tokens.set(kind, texture);
        owned.push(texture);
      }

      return texture;
    },
    vignette,
    wallShadow,
    destroy() {
      for (const texture of owned) {
        texture.destroy(true);
      }
    },
  };
}
