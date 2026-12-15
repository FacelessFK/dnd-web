/**
 * Every texture the WebGL map needs, painted once and packed into atlases so
 * the whole terrain layer batches into a handful of draw calls.
 */
import { CanvasSource, Rectangle, Texture } from 'pixi.js';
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
  paintRaisedBevel,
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

/** Atlas slot size when painted art is present: art is downsampled to this. */
const ART_SLOT_PX = 256;

/**
 * Paints `count` cells into one atlas and returns a lookup of sub-textures.
 *
 * Each slot is surrounded by a gutter filled with the slot's own content,
 * wrapped around: terrain tiles are seamless, so the gutter is exactly what
 * lies past the edge. Linear filtering and mipmaps then never sample a
 * neighbouring tile, even zoomed far out.
 */
type PaintedAtlas = {
  canvas: HTMLCanvasElement;
  frames: Rectangle[];
  mipmaps: boolean;
};

function paintAtlas(
  count: number,
  paint: (
    context: CanvasRenderingContext2D,
    index: number,
    size: number,
  ) => void,
  options: { slotPx?: number; mipmaps?: boolean } = {},
): PaintedAtlas {
  const slot = options.slotPx ?? TILE_PX;
  const gutter = options.mipmaps ? Math.max(2, slot / 16) : 1;
  const stride = slot + gutter * 2;
  const columns = Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / columns);
  const atlas = createCanvas(columns * stride, rows * stride);
  const scratch = createCanvas(slot, slot);

  for (let index = 0; index < count; index += 1) {
    const x = (index % columns) * stride;
    const y = Math.floor(index / columns) * stride;

    scratch.context.clearRect(0, 0, slot, slot);
    paint(scratch.context, index, slot);
    atlas.context.save();
    atlas.context.beginPath();
    atlas.context.rect(x, y, stride, stride);
    atlas.context.clip();

    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        atlas.context.drawImage(
          scratch.canvas,
          x + gutter + dx * slot,
          y + gutter + dy * slot,
        );
      }
    }

    atlas.context.restore();
  }

  const frames = Array.from({ length: count }, (_, index) => {
    const x = (index % columns) * stride + gutter;
    const y = Math.floor(index / columns) * stride + gutter;

    return new Rectangle(x, y, slot, slot);
  });

  return { canvas: atlas.canvas, frames, mipmaps: options.mipmaps ?? false };
}

/** GPU textures for one renderer, from an atlas painted once per page. */
function uploadAtlas(painted: PaintedAtlas): {
  source: Texture;
  frames: Texture[];
} {
  // An explicit source rather than `Texture.from`, which would register the
  // canvas in Pixi's global cache and hand a destroyed texture to the next
  // renderer that asked for it.
  const source = new Texture({
    source: new CanvasSource({
      autoGenerateMipmaps: painted.mipmaps,
      resource: painted.canvas,
      scaleMode: 'linear',
    }),
  });

  return {
    frames: painted.frames.map(
      (frame) => new Texture({ frame, source: source.source }),
    ),
    source,
  };
}

/**
 * Atlases are painted once per page and kept. The map remounts whenever the
 * HUD changes shape, and repainting - and, with painted art, re-decoding
 * every tile image - on each mount was enough to exhaust a software-rendered
 * browser. Once painted, the tile images themselves are released.
 */
let paintedAtlases: {
  floors: PaintedAtlas;
  faces: PaintedAtlas;
  liquids: PaintedAtlas;
} | null = null;

/** Procedural painters draw at `TILE_PX`; scale their result into a slot. */
function paintProcedural(
  context: CanvasRenderingContext2D,
  size: number,
  paint: (context: CanvasRenderingContext2D) => void,
): void {
  if (size === TILE_PX) {
    paint(context);
    return;
  }

  const small = createCanvas(TILE_PX, TILE_PX);

  paint(small.context);
  context.drawImage(small.canvas, 0, 0, size, size);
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
  if (!paintedAtlases) {
    // With painted tile art the atlases are built at the art's resolution and
    // mipmapped; procedural tiles that fill the gaps are scaled up to match.
    const artSlot = art?.hasTileArt()
      ? { mipmaps: true, slotPx: ART_SLOT_PX }
      : {};
    const floorsPainted = paintAtlas(
      PAINTED_TILES.length * TILE_VARIANTS,
      (ctx, i, size) => {
        const tile = PAINTED_TILES[Math.floor(i / TILE_VARIANTS)]!;
        const variant = i % TILE_VARIANTS;
        const image = art?.tileImage(tile, variant);

        if (image) {
          ctx.drawImage(image, 0, 0, size, size);
        } else {
          paintProcedural(ctx, size, (small) =>
            paintTileVariant(small, tile, variant),
          );
        }
      },
      artSlot,
    );
    const facesPainted = paintAtlas(
      RAISED_TILES.length * TILE_VARIANTS,
      (ctx, i, size) => {
        const tile = RAISED_TILES[Math.floor(i / TILE_VARIANTS)]!;
        const variant = i % TILE_VARIANTS;
        const image = art?.tileTopImage(tile, variant);

        if (image) {
          ctx.drawImage(image, 0, 0, size, size);
          paintRaisedBevel(ctx, size);
        } else {
          paintProcedural(ctx, size, (small) =>
            paintRaisedFace(small, tile, variant),
          );
        }
      },
      artSlot,
    );
    const liquidsPainted = paintAtlas(
      LIQUID_TILES.length * LIQUID_FRAMES,
      (ctx, i) =>
        paintLiquidFrame(
          ctx,
          LIQUID_TILES[Math.floor(i / LIQUID_FRAMES)]!,
          i % LIQUID_FRAMES,
        ),
    );

    paintedAtlases = {
      faces: facesPainted,
      floors: floorsPainted,
      liquids: liquidsPainted,
    };
    art?.releaseTileImages();
  }

  const floors = uploadAtlas(paintedAtlases.floors);
  const faces = uploadAtlas(paintedAtlases.faces);
  const liquids = uploadAtlas(paintedAtlases.liquids);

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
      const index = Math.max(0, PAINTED_TILES.indexOf(tile));

      return floors.frames[index * TILE_VARIANTS + (variant % TILE_VARIANTS)]!;
    },
    raisedFace(tile, variant) {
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
