/**
 * Static terrain for the WebGL map: built once per terrain payload, then only
 * animated (liquids shimmer, lava breathes). Panning and zooming never touch
 * it - the camera moves the parent container.
 *
 * World units are texture pixels: one map cell is `TILE_PX` wide.
 */
import { BlurFilter, Container, Graphics, Sprite } from 'pixi.js';
import type { GridDefinition, SceneTerrainTile } from '@dnd/protocol';

import { getTileStyle, hashCell } from '../tactical-map-render';
import type { MapRenderTerrain } from './frame';
import type { MapTextures } from './pixi-textures';
import {
  LIQUID_FRAMES,
  RAISED_DEPTH_PX,
  TILE_PX,
  TILE_VARIANTS,
} from './tile-painter';

/** Unknown ground. Opaque on purpose: there is nothing underneath to show. */
const UNKNOWN_FILL = 0x0b0b0e;
const DIM_SHADE = { alpha: 0.45, color: 0x04060e };
const LIQUID_FRAME_MS = 110;

type GlowSprite = { sprite: Sprite; phase: number; base: number };

export class PixiTerrainLayer {
  /** Floors, liquid sheen, wall shadows and raised faces, in draw order. */
  readonly ground = new Container();
  /** Additive light thrown by emissive tiles such as lava. */
  readonly glow = new Container();
  /** Fog and dim shading, softened at the edges. */
  readonly fog = new Graphics();
  readonly gridLines = new Graphics();
  /** Gilded edge of the map; stays visible at every zoom. */
  readonly frame = new Graphics();

  private readonly floors = new Container();
  private readonly liquids = new Container();
  private readonly shadows = new Container();
  private readonly faces = new Container();
  private liquidSprites: Array<{ sprite: Sprite; tile: SceneTerrainTile }> = [];
  private glowSprites: GlowSprite[] = [];
  private lastLiquidFrame = -1;

  constructor(private readonly textures: MapTextures) {
    this.ground.addChild(this.floors, this.liquids, this.shadows, this.faces);
    this.glow.blendMode = 'add';
    // Render groups keep their children's draw instructions and transforms on
    // the GPU: panning moves one group transform instead of re-walking every
    // tile sprite each frame. Only sprites that change (liquid frames, glow
    // flicker) are re-uploaded.
    this.ground.enableRenderGroup();
    this.glow.enableRenderGroup();
    // Blur only softens the boundary between known and unknown cells. The
    // interior of a fogged region stays fully opaque, and nothing is drawn
    // beneath an unknown cell for the blur to reveal.
    this.fog.filters = [new BlurFilter({ quality: 3, strength: 6 })];
  }

  build(terrain: MapRenderTerrain, grid: GridDefinition): void {
    for (const container of [
      this.floors,
      this.liquids,
      this.shadows,
      this.faces,
      this.glow,
    ]) {
      container.removeChildren().forEach((child) => child.destroy());
    }

    this.liquidSprites = [];
    this.glowSprites = [];
    this.lastLiquidFrame = -1;
    this.fog.clear();
    this.gridLines.clear();
    this.frame.clear();

    const tileAt = (x: number, y: number) =>
      x < 0 || y < 0 || x >= grid.width || y >= grid.height
        ? null
        : (terrain.tiles[y * grid.width + x] ?? null);
    const isRaised = (x: number, y: number) => {
      const tile = tileAt(x, y);

      return tile !== null && getTileStyle(tile).raised;
    };

    for (let y = 0; y < grid.height; y += 1) {
      for (let x = 0; x < grid.width; x += 1) {
        const tile = tileAt(x, y);
        const left = x * TILE_PX;
        const top = y * TILE_PX;

        if (!tile) {
          this.fog.rect(left, top, TILE_PX, TILE_PX).fill(UNKNOWN_FILL);
          continue;
        }

        const style = getTileStyle(tile);
        const variant = Math.floor(hashCell(x, y, 3) * TILE_VARIANTS);

        if (style.raised) {
          // The block's side shows in the cell itself; its top face is lifted
          // so a wall reads as standing up out of the floor.
          const side = new Sprite(this.textures.floor(tile, variant));

          side.position.set(left, top);
          // Explicit size: painted art may be larger than one cell's worth.
          side.setSize(TILE_PX, TILE_PX);
          side.tint = 0x6a625a;
          this.floors.addChild(side);

          const face = new Sprite(this.textures.raisedFace(tile, variant));

          face.position.set(left, top - RAISED_DEPTH_PX);
          face.setSize(TILE_PX, TILE_PX);
          this.faces.addChild(face);
        } else {
          const floor = new Sprite(this.textures.floor(tile, variant));

          floor.position.set(left, top);
          floor.setSize(TILE_PX, TILE_PX);
          this.floors.addChild(floor);

          if (style.liquid && this.textures.liquid(tile, 0)) {
            const sheen = new Sprite(this.textures.liquid(tile, 0)!);

            sheen.position.set(left, top);
            this.liquids.addChild(sheen);
            this.liquidSprites.push({ sprite: sheen, tile });
          }

          // A shadow falls only on known, unraised ground below a wall: a
          // shadow on fog would claim there is floor there.
          if (isRaised(x, y - 1)) {
            const shadow = new Sprite(this.textures.wallShadow);

            shadow.position.set(left, top);
            shadow.width = TILE_PX;
            shadow.height = TILE_PX * 0.32;
            this.shadows.addChild(shadow);
          }
        }

        if (style.glow) {
          const glow = new Sprite(this.textures.light);
          const base = 0.32 + hashCell(x, y, 8) * 0.12;

          glow.anchor.set(0.5);
          glow.position.set(left + TILE_PX / 2, top + TILE_PX / 2);
          glow.width = TILE_PX * 3.2;
          glow.height = TILE_PX * 3.2;
          glow.tint = 0xff7a1a;
          glow.alpha = base;
          this.glow.addChild(glow);
          this.glowSprites.push({
            base,
            phase: hashCell(x, y, 9) * Math.PI * 2,
            sprite: glow,
          });
        }

        if (terrain.illumination[y * grid.width + x] === 'dim') {
          this.fog.rect(left, top, TILE_PX, TILE_PX).fill(DIM_SHADE);
        }
      }
    }

    for (let x = 0; x <= grid.width; x += 1) {
      this.gridLines
        .moveTo(x * TILE_PX, 0)
        .lineTo(x * TILE_PX, grid.height * TILE_PX);
    }

    for (let y = 0; y <= grid.height; y += 1) {
      this.gridLines
        .moveTo(0, y * TILE_PX)
        .lineTo(grid.width * TILE_PX, y * TILE_PX);
    }

    this.gridLines.stroke({ alpha: 0.28, color: 0x000000, pixelLine: true });
    this.frame
      .rect(-2, -2, grid.width * TILE_PX + 4, grid.height * TILE_PX + 4)
      .stroke({ alpha: 0.35, color: 0xf5c56c, width: 4 });
  }

  tick(now: number, cellScreenPx: number): void {
    const frame = Math.floor(now / LIQUID_FRAME_MS) % LIQUID_FRAMES;

    if (frame !== this.lastLiquidFrame) {
      this.lastLiquidFrame = frame;

      for (const { sprite, tile } of this.liquidSprites) {
        sprite.texture = this.textures.liquid(tile, frame)!;
      }
    }

    for (const glow of this.glowSprites) {
      glow.sprite.alpha =
        glow.base + Math.sin(now * 0.0021 + glow.phase) * 0.08;
    }

    // Grid lines disappear when cells get too small to read through them.
    this.gridLines.visible = cellScreenPx >= 16;
  }

  destroy(): void {
    this.ground.destroy({ children: true });
    this.glow.destroy({ children: true });
    this.fog.destroy();
    this.gridLines.destroy();
    this.frame.destroy();
  }
}
