import {
  Application,
  Container,
  Graphics,
  Sprite,
  Text,
  Texture,
  type TextStyleOptions,
} from 'pixi.js';

import type { GridDefinition, SceneTerrainTile } from '@dnd/protocol';
import type { ScenePosition } from '@dnd/protocol';

import {
  diffTokens,
  getHitShake,
  getMoveDurationSeconds,
  getStepHop,
  interpolatePosition,
  type TokenSnapshot,
} from '../../lib/board-animation';
import {
  DECOR_TEXTURE_SIZE,
  TILE_TEXTURE_SIZE,
  TILE_VARIANTS,
  TOKEN_TEXTURE_HEIGHT,
  TOKEN_TEXTURE_WIDTH,
  WALL_LIFT,
  paintDecor,
  paintFlame,
  paintFloorTile,
  paintGlow,
  paintTokenFigure,
  paintVignette,
  paintWall,
  paintWallShadow,
} from '../../lib/board-textures';
import {
  getHealthColor,
  getTileStyle,
  hashCell,
  type MapCamera,
  type MapDecor,
  type MapToken,
  type ViewportSize,
} from '../../lib/tactical-map-render';

// PixiJS (WebGL) drawing layer for the tactical map. It is a pure view: the
// React component keeps owning camera, pointer input, selection, and every
// server command, and pushes a snapshot in through `update`. Nothing in here
// decides a position, HP value, or visibility. Animations only interpolate
// between two read-model snapshots the server already produced.

/** Maps above this many cells fall back to the Canvas 2D renderer. */
export const PIXI_MAX_CELLS = 12_000;

export type PixiBoardState = {
  camera: MapCamera;
  decor: MapDecor[];
  grid: GridDefinition;
  hoveredCell: ScenePosition | null;
  reachableCellKeys: ReadonlySet<string>;
  selectedCell: ScenePosition;
  selectedSceneEntityId: string;
  terrainTiles: SceneTerrainTile[];
  tokens: MapToken[];
  viewport: ViewportSize;
};

type TokenView = {
  id: string;
  root: Container;
  figure: Sprite;
  shadow: Graphics;
  rings: Graphics;
  turnRing: Graphics;
  targetRing: Graphics;
  hpBar: Graphics;
  label: Text;
  token: MapToken;
  /** Displayed (animated) position in cells. */
  display: { x: number; y: number };
  move: {
    from: { x: number; y: number };
    to: { x: number; y: number };
    start: number;
    duration: number;
  } | null;
  hitStart: number | null;
  fade: number;
  baseFigureHeight: number;
};

type Popup = {
  text: Text;
  cell: { x: number; y: number };
  start: number;
  duration: number;
  color: string;
};

type Ember = {
  kind: 'ember' | 'burst';
  sprite: Sprite;
  x: number;
  y: number;
  start: number;
  life: number;
  drift: number;
};

const CELL_FLOOR_CLEAR = 0x050405;

function canvasTexture(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D) => void,
): Texture {
  const canvas = document.createElement('canvas');

  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');

  if (ctx) {
    draw(ctx);
  }

  return Texture.from(canvas);
}

function hexColor(value: string): number {
  return Number.parseInt(value.replace('#', ''), 16);
}

export class PixiBoardRenderer {
  private readonly app: Application;
  private readonly world = new Container();
  private readonly floorLayer = new Container();
  private readonly fxFloorLayer = new Container();
  private readonly wallLayer = new Container();
  private readonly highlightLayer = new Container();
  private readonly decorLayer = new Container();
  private readonly tokenLayer = new Container();
  private readonly lightLayer = new Container();
  private readonly screenLayer = new Container();
  private readonly rangeGraphics = new Graphics();
  private readonly cursorGraphics = new Graphics();
  private readonly frameGraphics = new Graphics();
  private readonly textures = new Map<string, Texture>();
  private readonly tokenViews = new Map<string, TokenView>();
  private readonly decorSprites = new Map<
    string,
    { sprite: Sprite; item: MapDecor }
  >();
  private readonly popups: Popup[] = [];
  private readonly embers: Ember[] = [];
  private liquidSprites: Array<{
    sprite: Sprite;
    phase: number;
    base: number;
    lava: boolean;
  }> = [];
  private lavaCells: Array<{ x: number; y: number }> = [];
  private flames: Array<{ sprite: Sprite; phase: number }> = [];
  private readonly turnGlow: Sprite;
  private readonly vignette: Sprite;
  private state: PixiBoardState | null = null;
  private terrainKey: SceneTerrainTile[] | null = null;
  private terrainGrid: GridDefinition | null = null;
  private previousTokens: TokenSnapshot[] | null = null;
  private time = 0;
  private reachableKey: ReadonlySet<string> | null = null;
  private destroyed = false;
  private readonly labelStyle: TextStyleOptions = {
    align: 'center',
    fill: 0xfff3da,
    fontFamily: 'ui-sans-serif, system-ui, sans-serif',
    fontSize: 12,
    fontWeight: '700',
    stroke: { color: 0x120a04, width: 3 },
  };

  private constructor(app: Application) {
    this.app = app;

    this.world.addChild(
      this.floorLayer,
      this.fxFloorLayer,
      this.wallLayer,
      this.highlightLayer,
      this.decorLayer,
      this.tokenLayer,
      this.lightLayer,
    );
    this.highlightLayer.addChild(this.rangeGraphics, this.cursorGraphics);
    this.wallLayer.sortableChildren = false;
    this.tokenLayer.sortableChildren = true;

    this.turnGlow = new Sprite(this.getTexture('glow-warm'));
    this.turnGlow.anchor.set(0.5);
    this.turnGlow.blendMode = 'add';
    this.turnGlow.visible = false;
    this.lightLayer.addChild(this.turnGlow);

    this.vignette = new Sprite(
      this.getTexture('vignette', 256, 256, (ctx) => paintVignette(ctx)),
    );
    this.screenLayer.addChild(this.vignette);

    app.stage.addChild(this.world, this.frameGraphics, this.screenLayer);
    app.ticker.add(this.tick);
  }

  /** Returns null when WebGL is unavailable so the caller can fall back. */
  static async create(host: HTMLElement): Promise<PixiBoardRenderer | null> {
    const app = new Application();

    try {
      await app.init({
        antialias: true,
        autoDensity: true,
        backgroundColor: CELL_FLOOR_CLEAR,
        height: Math.max(1, host.clientHeight),
        preference: 'webgl',
        resolution: Math.min(window.devicePixelRatio || 1, 2),
        width: Math.max(1, host.clientWidth),
      });
    } catch {
      try {
        app.destroy(true);
      } catch {
        // Initialisation failed before there was anything to tear down.
      }

      return null;
    }

    app.canvas.style.display = 'block';
    host.appendChild(app.canvas);

    return new PixiBoardRenderer(app);
  }

  private getTexture(
    key: string,
    width = TILE_TEXTURE_SIZE * 2,
    height = TILE_TEXTURE_SIZE * 2,
    draw?: (ctx: CanvasRenderingContext2D) => void,
  ): Texture {
    const cached = this.textures.get(key);

    if (cached) {
      return cached;
    }

    let texture: Texture;

    if (key === 'glow-warm') {
      texture = canvasTexture(width, height, (ctx) =>
        paintGlow(ctx, [255, 178, 90]),
      );
    } else if (key === 'glow-lava') {
      texture = canvasTexture(width, height, (ctx) =>
        paintGlow(ctx, [255, 110, 30]),
      );
    } else if (key === 'glow-hit') {
      texture = canvasTexture(width, height, (ctx) =>
        paintGlow(ctx, [255, 70, 50]),
      );
    } else if (key === 'glow-heal') {
      texture = canvasTexture(width, height, (ctx) =>
        paintGlow(ctx, [90, 255, 160]),
      );
    } else if (key === 'flame') {
      texture = canvasTexture(TILE_TEXTURE_SIZE, TILE_TEXTURE_SIZE, (ctx) =>
        paintFlame(ctx),
      );
    } else if (key === 'wall-shadow') {
      texture = canvasTexture(TILE_TEXTURE_SIZE, TILE_TEXTURE_SIZE, (ctx) =>
        paintWallShadow(ctx),
      );
    } else if (key.startsWith('tile:')) {
      const [, tile, variant] = key.split(':');

      texture = canvasTexture(TILE_TEXTURE_SIZE, TILE_TEXTURE_SIZE, (ctx) =>
        paintFloorTile(ctx, tile as SceneTerrainTile, Number(variant)),
      );
    } else if (key.startsWith('wall:')) {
      const [, tile, variant] = key.split(':');

      texture = canvasTexture(
        TILE_TEXTURE_SIZE,
        Math.round(TILE_TEXTURE_SIZE * (1 + WALL_LIFT)),
        (ctx) => paintWall(ctx, tile as SceneTerrainTile, Number(variant)),
      );
    } else if (key.startsWith('token:')) {
      const kind = key.slice('token:'.length) as MapToken['kind'];

      texture = canvasTexture(
        TOKEN_TEXTURE_WIDTH,
        TOKEN_TEXTURE_HEIGHT,
        (ctx) => paintTokenFigure(ctx, kind),
      );
    } else if (key.startsWith('decor:')) {
      const [, kind, seed] = key.split(':');

      texture = canvasTexture(DECOR_TEXTURE_SIZE, DECOR_TEXTURE_SIZE, (ctx) =>
        paintDecor(ctx, kind as MapDecor['kind'], Number(seed)),
      );
    } else {
      texture = canvasTexture(width, height, (ctx) => draw?.(ctx));
    }

    this.textures.set(key, texture);

    return texture;
  }

  resize(viewport: ViewportSize): void {
    if (this.destroyed) {
      return;
    }

    this.app.renderer.resize(viewport.width, viewport.height);
    this.vignette.width = viewport.width;
    this.vignette.height = viewport.height;
  }

  update(state: PixiBoardState): void {
    if (this.destroyed) {
      return;
    }

    const previousState = this.state;

    this.state = state;

    if (
      !previousState ||
      previousState.viewport.width !== state.viewport.width ||
      previousState.viewport.height !== state.viewport.height
    ) {
      this.resize(state.viewport);
    }

    if (
      this.terrainKey !== state.terrainTiles ||
      this.terrainGrid !== state.grid
    ) {
      this.rebuildTerrain(state);
    }

    this.syncTokens(state);
    this.syncDecor(state);
    this.drawHighlights(state);
    this.applyCamera(state);
  }

  private applyCamera(state: PixiBoardState): void {
    const { camera, viewport } = state;

    this.world.scale.set(camera.scale);
    this.world.position.set(
      viewport.width / 2 - camera.centerX * camera.scale,
      viewport.height / 2 - camera.centerY * camera.scale,
    );

    this.frameGraphics.clear();
    this.frameGraphics
      .rect(
        this.world.x - 1,
        this.world.y - 1,
        state.grid.width * camera.scale + 2,
        state.grid.height * camera.scale + 2,
      )
      .stroke({ alpha: 0.4, color: 0xf5c56c, width: 2 });
  }

  private rebuildTerrain(state: PixiBoardState): void {
    for (const layer of [this.floorLayer, this.fxFloorLayer, this.wallLayer]) {
      for (const child of layer.removeChildren()) {
        child.destroy();
      }
    }

    this.liquidSprites = [];
    this.flames = [];
    this.lavaCells = [];
    this.terrainKey = state.terrainTiles;
    this.terrainGrid = state.grid;

    const { grid, terrainTiles } = state;
    const tileAt = (x: number, y: number): SceneTerrainTile =>
      terrainTiles[y * grid.width + x] ?? 'stone';

    for (let y = 0; y < grid.height; y += 1) {
      for (let x = 0; x < grid.width; x += 1) {
        const tile = tileAt(x, y);
        const style = getTileStyle(tile);
        const variant = Math.floor(hashCell(x, y, 3) * TILE_VARIANTS);

        if (style.raised) {
          // The floor under a wall keeps the board from showing a hole when a
          // wall face lifts off the cell.
          const under = new Sprite(this.getTexture('tile:stone:0'));

          under.position.set(x, y);
          under.width = 1;
          under.height = 1;
          under.tint = 0x222222;
          this.floorLayer.addChild(under);

          const wall = new Sprite(this.getTexture(`wall:${tile}:${variant}`));

          wall.anchor.set(0, 1);
          wall.position.set(x, y + 1);
          wall.width = 1;
          wall.height = 1 + WALL_LIFT;
          this.wallLayer.addChild(wall);

          const below = y + 1;

          if (below < grid.height && !getTileStyle(tileAt(x, below)).raised) {
            const shadow = new Sprite(this.getTexture('wall-shadow'));

            shadow.position.set(x, below);
            shadow.width = 1;
            shadow.height = 0.38;
            this.fxFloorLayer.addChild(shadow);
          }

          continue;
        }

        const sprite = new Sprite(this.getTexture(`tile:${tile}:${variant}`));

        sprite.position.set(x, y);
        sprite.width = 1;
        sprite.height = 1;
        this.floorLayer.addChild(sprite);

        if (style.liquid) {
          const lava = tile === 'lava';
          const sheen = new Sprite(
            this.getTexture(`tile:${tile}:${(variant + 1) % TILE_VARIANTS}`),
          );

          sheen.position.set(x, y);
          sheen.width = 1;
          sheen.height = 1;
          sheen.alpha = 0.4;
          sheen.blendMode = lava ? 'add' : 'screen';
          this.fxFloorLayer.addChild(sheen);
          this.liquidSprites.push({
            base: lava ? 0.35 : 0.22,
            lava,
            phase: hashCell(x, y, 9) * Math.PI * 2,
            sprite: sheen,
          });

          if (lava) {
            this.lavaCells.push({ x, y });

            const glow = new Sprite(this.getTexture('glow-lava'));

            glow.anchor.set(0.5);
            glow.position.set(x + 0.5, y + 0.5);
            glow.width = 2.8;
            glow.height = 2.8;
            glow.alpha = 0.55;
            glow.blendMode = 'add';
            this.fxFloorLayer.addChild(glow);
            this.liquidSprites.push({
              base: 0.5,
              lava: true,
              phase: hashCell(x, y, 11) * Math.PI * 2,
              sprite: glow,
            });

            if (hashCell(x, y, 13) > 0.45) {
              const flame = new Sprite(this.getTexture('flame'));

              flame.anchor.set(0.5, 0.9);
              flame.position.set(x + 0.2 + hashCell(x, y, 15) * 0.6, y + 0.8);
              flame.blendMode = 'add';
              this.fxFloorLayer.addChild(flame);
              this.flames.push({
                phase: hashCell(x, y, 17) * Math.PI * 2,
                sprite: flame,
              });
            }
          }
        }
      }
    }

    // Grid lines as one batched Graphics instead of per-cell strokes.
    const lines = new Graphics();

    for (let x = 0; x <= grid.width; x += 1) {
      lines.moveTo(x, 0).lineTo(x, grid.height);
    }

    for (let y = 0; y <= grid.height; y += 1) {
      lines.moveTo(0, y).lineTo(grid.width, y);
    }

    lines.stroke({ alpha: 0.18, color: 0x000000, width: 1 / 48 });
    this.fxFloorLayer.addChild(lines);
  }

  private syncDecor(state: PixiBoardState): void {
    const seen = new Set<string>();

    for (const item of state.decor) {
      seen.add(item.id);

      let entry = this.decorSprites.get(item.id);

      if (!entry) {
        const seed = Math.floor(
          hashCell(item.position.x, item.position.y, 21) * 1e6,
        );
        const sprite = new Sprite(
          this.getTexture(`decor:${item.kind}:${seed}`),
        );

        sprite.anchor.set(0.5);
        this.decorLayer.addChild(sprite);
        entry = { item, sprite };
        this.decorSprites.set(item.id, entry);
      }

      entry.item = item;

      const { sprite } = entry;
      const w = item.footprint.width;
      const h = item.footprint.height;

      sprite.position.set(item.position.x + w / 2, item.position.y + h / 2);
      sprite.width = w * 0.92;
      sprite.height = h * 0.92;
      sprite.alpha = item.hidden ? 0.45 : 1;
      sprite.tint =
        item.id === state.selectedSceneEntityId ? 0xfff0b0 : 0xffffff;
      sprite.blendMode = item.kind === 'transition' ? 'add' : 'normal';
    }

    for (const [id, entry] of this.decorSprites) {
      if (!seen.has(id)) {
        entry.sprite.destroy();
        this.decorSprites.delete(id);
      }
    }
  }

  private syncTokens(state: PixiBoardState): void {
    const diff = this.previousTokens
      ? diffTokens(this.previousTokens, state.tokens)
      : null;

    this.previousTokens = state.tokens.map((token) => ({
      defeated: token.defeated,
      footprint: token.footprint,
      hp: token.hp ? { ...token.hp } : null,
      id: token.id,
      position: { ...token.position },
    }));

    const seen = new Set<string>();

    for (const token of state.tokens) {
      seen.add(token.id);

      let view = this.tokenViews.get(token.id);

      if (!view) {
        view = this.createTokenView(token);
        this.tokenViews.set(token.id, view);

        if (diff?.appeared.includes(token.id)) {
          view.fade = 0;
        }
      }

      view.token = token;
    }

    for (const [id, view] of this.tokenViews) {
      if (!seen.has(id)) {
        view.root.destroy({ children: true });
        this.tokenViews.delete(id);
      }
    }

    if (!diff) {
      for (const view of this.tokenViews.values()) {
        view.display = { ...view.token.position };
      }

      return;
    }

    for (const move of diff.moved) {
      const view = this.tokenViews.get(move.id);

      if (!view) {
        continue;
      }

      view.move = {
        // Continue from where the token is drawn so back-to-back moves do not
        // snap, then ease to the server-reported cell.
        duration: getMoveDurationSeconds(view.display, move.to),
        from: { ...view.display },
        start: this.time,
        to: move.to,
      };
    }

    for (const change of diff.hpChanged) {
      const view = this.tokenViews.get(change.id);

      if (!view) {
        continue;
      }

      const heal = change.delta < 0;

      if (!heal) {
        view.hitStart = this.time;
      }

      this.spawnPopup(
        view,
        heal ? `+${-change.delta}` : `-${change.delta}`,
        heal ? '#7dffb0' : '#ff6b5a',
      );
      this.spawnBurst(view, heal ? 'glow-heal' : 'glow-hit');
    }
  }

  private createTokenView(token: MapToken): TokenView {
    const root = new Container();
    const shadow = new Graphics();
    const turnRing = new Graphics();
    const targetRing = new Graphics();
    const rings = new Graphics();
    const hpBar = new Graphics();
    const figure = new Sprite(this.getTexture(`token:${token.kind}`));
    const label = new Text({ style: this.labelStyle, text: token.name });

    figure.anchor.set(0.5, 0.92);

    shadow.ellipse(0, 0, 0.42, 0.17).fill({ alpha: 0.5, color: 0x000000 });
    turnRing
      .ellipse(0, 0, 0.5, 0.21)
      .stroke({ alpha: 1, color: 0xffd070, width: 0.07 });
    targetRing
      .ellipse(0, 0, 0.55, 0.23)
      .stroke({ alpha: 1, color: 0xff6a55, width: 0.06 });
    rings
      .ellipse(0, 0, 0.46, 0.19)
      .stroke({
        alpha: 0.7,
        color: hexColor(this.ringColor(token)),
        width: 0.04,
      });

    root.addChild(shadow, rings, turnRing, targetRing, figure, hpBar);
    this.tokenLayer.addChild(root);
    label.anchor.set(0.5, 0);
    this.screenLayer.addChild(label);

    return {
      baseFigureHeight: 0,
      display: { ...token.position },
      fade: 1,
      figure,
      hitStart: null,
      hpBar,
      id: token.id,
      label,
      move: null,
      rings,
      root,
      shadow,
      targetRing,
      token,
      turnRing,
    };
  }

  private ringColor(token: MapToken): string {
    return (
      {
        ally: '#8ff0c0',
        monster: '#ff9b86',
        npc: '#ffd68a',
        player: '#8fd6ff',
      } as const
    )[token.kind];
  }

  private spawnPopup(view: TokenView, text: string, color: string): void {
    const popup = new Text({
      style: {
        ...this.labelStyle,
        fill: color,
        fontSize: 22,
        fontWeight: '900',
        stroke: { color: 0x0b0503, width: 4 },
      },
      text,
    });

    popup.anchor.set(0.5);
    this.screenLayer.addChild(popup);
    this.popups.push({
      cell: { x: view.display.x, y: view.display.y },
      color,
      duration: 1.15,
      start: this.time,
      text: popup,
    });
  }

  private spawnBurst(view: TokenView, textureKey: string): void {
    const sprite = new Sprite(this.getTexture(textureKey));

    sprite.anchor.set(0.5);
    sprite.blendMode = 'add';
    sprite.position.set(
      view.display.x + view.token.footprint.width / 2,
      view.display.y + view.token.footprint.height / 2 - 0.2,
    );
    this.lightLayer.addChild(sprite);
    this.embers.push({
      drift: 0,
      kind: 'burst',
      life: 0.45,
      sprite,
      start: this.time,
      x: 0,
      y: 0,
    });
  }

  private drawHighlights(state: PixiBoardState): void {
    const range = this.rangeGraphics;

    if (this.reachableKey !== state.reachableCellKeys) {
      this.reachableKey = state.reachableCellKeys;
      range.clear();

      for (const key of state.reachableCellKeys) {
        const [rawX, rawY] = key.split(',');
        const x = Number(rawX);
        const y = Number(rawY);

        range.rect(x + 0.03, y + 0.03, 0.94, 0.94);
      }

      range.fill({ alpha: 0.2, color: 0x5eead4 });

      for (const key of state.reachableCellKeys) {
        const [rawX, rawY] = key.split(',');
        const x = Number(rawX);
        const y = Number(rawY);

        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ] as const) {
          if (state.reachableCellKeys.has(`${x + dx},${y + dy}`)) {
            continue;
          }

          if (dx === 1) {
            range.moveTo(x + 1, y).lineTo(x + 1, y + 1);
          } else if (dx === -1) {
            range.moveTo(x, y).lineTo(x, y + 1);
          } else if (dy === 1) {
            range.moveTo(x, y + 1).lineTo(x + 1, y + 1);
          } else {
            range.moveTo(x, y).lineTo(x + 1, y);
          }
        }
      }

      range.stroke({ alpha: 0.75, color: 0x5eead4, width: 0.045 });
    }

    const cursor = this.cursorGraphics;
    const { hoveredCell, selectedCell } = state;

    cursor.clear();

    if (hoveredCell) {
      cursor
        .rect(hoveredCell.x + 0.03, hoveredCell.y + 0.03, 0.94, 0.94)
        .stroke({ alpha: 0.45, color: 0xffecbe, width: 0.035 });
    }

    const { x, y } = selectedCell;
    const c = 0.28;

    cursor
      .moveTo(x, y + c)
      .lineTo(x, y)
      .lineTo(x + c, y)
      .moveTo(x + 1 - c, y)
      .lineTo(x + 1, y)
      .lineTo(x + 1, y + c)
      .moveTo(x + 1, y + 1 - c)
      .lineTo(x + 1, y + 1)
      .lineTo(x + 1 - c, y + 1)
      .moveTo(x + c, y + 1)
      .lineTo(x, y + 1)
      .lineTo(x, y + 1 - c)
      .stroke({ alpha: 1, color: 0xffd67a, width: 0.06 });
  }

  private readonly tick = (): void => {
    const state = this.state;

    if (this.destroyed || !state) {
      return;
    }

    const dt = Math.min(0.1, this.app.ticker.deltaMS / 1000);

    this.time += dt;

    const t = this.time;

    this.rangeGraphics.alpha = 0.75 + Math.sin(t * 3.2) * 0.25;

    for (const liquid of this.liquidSprites) {
      liquid.sprite.alpha =
        liquid.base +
        Math.sin(t * (liquid.lava ? 2.2 : 1.4) + liquid.phase) * 0.12;
    }

    for (const flame of this.flames) {
      const flicker =
        0.75 +
        Math.sin(t * 9 + flame.phase) * 0.18 +
        Math.sin(t * 5.3 + flame.phase * 2) * 0.1;

      flame.sprite.scale.set(
        0.5 * flicker,
        0.62 * flicker * (1 + Math.sin(t * 7 + flame.phase) * 0.15),
      );
      flame.sprite.alpha = 0.55 + Math.sin(t * 11 + flame.phase) * 0.2;
    }

    this.spawnEmbers(t, state);
    this.tickEmbers(t);

    let torch: TokenView | null = null;

    for (const view of this.tokenViews.values()) {
      this.tickToken(view, t, state);

      if (view.token.isCurrentTurn && !view.token.defeated) {
        torch = view;
      }
    }

    if (torch) {
      this.turnGlow.visible = true;
      this.turnGlow.position.set(
        torch.display.x + torch.token.footprint.width / 2,
        torch.display.y + torch.token.footprint.height / 2,
      );
      const flicker = 1 + Math.sin(t * 5) * 0.03;

      this.turnGlow.width = 11 * flicker;
      this.turnGlow.height = 11 * flicker;
      this.turnGlow.alpha = 0.22;
    } else {
      this.turnGlow.visible = false;
    }

    this.tickPopups(t, state);
  };

  private tickToken(view: TokenView, t: number, state: PixiBoardState): void {
    const { token } = view;
    const target = token.position;
    let hop = 0;

    if (view.move) {
      const progress = (t - view.move.start) / view.move.duration;

      if (progress >= 1) {
        view.display = { ...view.move.to };
        view.move = null;
      } else {
        view.display = interpolatePosition(
          view.move.from,
          view.move.to,
          progress,
        );
        hop = getStepHop(
          progress,
          Math.max(
            Math.abs(view.move.to.x - view.move.from.x),
            Math.abs(view.move.to.y - view.move.from.y),
          ),
        );
      }
    } else if (view.display.x !== target.x || view.display.y !== target.y) {
      view.display = { ...target };
    }

    let shake = 0;
    let flash = 0;

    if (view.hitStart !== null) {
      const progress = (t - view.hitStart) / 0.42;

      if (progress >= 1) {
        view.hitStart = null;
      } else {
        shake = getHitShake(progress) * 0.09;
        flash = 1 - progress;
      }
    }

    view.fade = Math.min(1, view.fade + 0.06);

    const fw = token.footprint.width;
    const fh = token.footprint.height;
    const cx = view.display.x + fw / 2 + shake;
    const cy = view.display.y + fh / 2;
    const footY = cy + fh * 0.28;
    const figureWidth = Math.min(fw, fh) * 0.95;
    const figureHeight =
      figureWidth * (TOKEN_TEXTURE_HEIGHT / TOKEN_TEXTURE_WIDTH);

    view.root.position.set(cx, footY);
    view.root.zIndex = footY;
    view.shadow.scale.set(Math.min(fw, fh));
    view.rings.scale.set(Math.min(fw, fh));
    view.turnRing.scale.set(Math.min(fw, fh));
    view.targetRing.scale.set(Math.min(fw, fh));

    view.figure.width = figureWidth;
    view.figure.height = figureHeight;
    view.figure.position.set(0, -hop * 0.14);

    if (token.defeated) {
      view.figure.rotation = -1.35;
      view.figure.position.set(0.1 * figureWidth, 0.05);
      view.figure.tint = 0x777777;
      view.root.alpha = 0.6 * view.fade;
    } else {
      view.figure.rotation = 0;
      view.root.alpha = view.fade;
      view.figure.tint = flash > 0 ? mixTint(flash) : 0xffffff;
    }

    view.turnRing.visible = token.isCurrentTurn && !token.defeated;
    view.turnRing.alpha = 0.55 + Math.sin(t * 4.5) * 0.4;
    view.targetRing.visible = token.isTarget;
    view.targetRing.rotation = 0;
    view.targetRing.alpha = 0.7 + Math.sin(t * 6) * 0.3;
    view.rings.alpha = token.isSelected ? 1 : 0.55;

    // HP bar: drawn above the figure in cell units.
    view.hpBar.clear();

    if (token.hp && token.hp.max > 0 && !token.defeated) {
      const ratio = Math.min(1, Math.max(0, token.hp.current / token.hp.max));
      const barWidth = Math.min(fw, fh) * 0.78;
      const barY = -figureHeight * 0.98;

      view.hpBar
        .roundRect(
          -barWidth / 2 - 0.02,
          barY - 0.02,
          barWidth + 0.04,
          0.12,
          0.05,
        )
        .fill({ alpha: 0.85, color: 0x120a04 });
      view.hpBar
        .roundRect(
          -barWidth / 2,
          barY,
          Math.max(0.02, barWidth * ratio),
          0.08,
          0.04,
        )
        .fill({ color: hexColor(getHealthColor(ratio)) });
    }

    // Name label in screen space so text stays crisp at every zoom level.
    const scale = state.camera.scale;
    const screenX = this.world.x + cx * scale;
    const screenY = this.world.y + footY * scale;

    view.label.visible = scale >= 34 && !token.defeated;
    view.label.position.set(screenX, screenY + scale * 0.1);
    view.label.alpha = view.fade;
  }

  private spawnEmbers(t: number, state: PixiBoardState): void {
    if (this.lavaCells.length === 0 || this.embers.length > 70) {
      return;
    }

    if (Math.random() > 0.25) {
      return;
    }

    // Visual noise only: never feeds back into game state.
    const cell =
      this.lavaCells[Math.floor(Math.random() * this.lavaCells.length)];

    if (!cell) {
      return;
    }

    const sprite = new Sprite(this.getTexture('glow-lava'));

    sprite.anchor.set(0.5);
    sprite.blendMode = 'add';
    sprite.width = 0.14;
    sprite.height = 0.14;
    this.lightLayer.addChild(sprite);
    this.embers.push({
      drift: (Math.random() - 0.5) * 0.5,
      kind: 'ember',
      life: 1.4 + Math.random() * 1.2,
      sprite,
      start: t,
      x: cell.x + Math.random(),
      y: cell.y + 0.4 + Math.random() * 0.5,
    });

    void state;
  }

  private tickEmbers(t: number): void {
    for (let index = this.embers.length - 1; index >= 0; index -= 1) {
      const ember = this.embers[index];

      if (!ember) {
        continue;
      }

      const progress = (t - ember.start) / ember.life;

      if (progress >= 1) {
        ember.sprite.destroy();
        this.embers.splice(index, 1);
        continue;
      }

      if (ember.kind === 'ember') {
        ember.sprite.position.set(
          ember.x + ember.drift * progress,
          ember.y - progress * 1.3,
        );
        ember.sprite.alpha = (1 - progress) * 0.9;
      } else {
        // Hit/heal burst: expands and fades in place.
        ember.sprite.width = 0.8 + progress * 1.4;
        ember.sprite.height = 0.8 + progress * 1.4;
        ember.sprite.alpha = (1 - progress) * 0.85;
      }
    }
  }

  private tickPopups(t: number, state: PixiBoardState): void {
    const scale = state.camera.scale;

    for (let index = this.popups.length - 1; index >= 0; index -= 1) {
      const popup = this.popups[index];

      if (!popup) {
        continue;
      }

      const progress = (t - popup.start) / popup.duration;

      if (progress >= 1) {
        popup.text.destroy();
        this.popups.splice(index, 1);
        continue;
      }

      const rise = 1 - (1 - progress) ** 2;

      popup.text.position.set(
        this.world.x + (popup.cell.x + 0.5) * scale,
        this.world.y + (popup.cell.y - 0.2 - rise * 0.9) * scale,
      );
      popup.text.alpha = progress < 0.7 ? 1 : 1 - (progress - 0.7) / 0.3;
      popup.text.scale.set(
        progress < 0.15 ? 0.6 + (progress / 0.15) * 0.6 : 1.2 - progress * 0.2,
      );
    }
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }

    this.destroyed = true;
    this.app.ticker.remove(this.tick);

    for (const texture of this.textures.values()) {
      texture.destroy(true);
    }

    this.app.destroy(true, { children: true });
  }
}

function mixTint(flash: number): number {
  const channel = Math.round(255 - flash * 170);

  return (255 << 16) | (channel << 8) | channel;
}
