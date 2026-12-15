/**
 * Scene entities for the WebGL map: doors that swing, gates whose bars lift,
 * stairs, swirling portals, archways, props, spawn runes, and the light a
 * torch throws. One persistent view per entity, so a door that opens is the
 * same door animating rather than a new one appearing.
 */
import { Container, Graphics, Sprite, Texture } from 'pixi.js';

import type { MapDecor } from '../tactical-map-render';
import { paintDecorPart, type DecorPart } from './decor-painter';
import type { MapArt } from './pixi-art';
import {
  hasOpenState,
  resolveDecorVisual,
  retargetOpenness,
  sampleOpenness,
  type DecorVisual,
  type OpennessMotion,
} from './entity-visuals';
import { TILE_PX } from './tile-painter';

const SELECTION = 0xffd67a;
const HIDDEN_OUTLINE = 0xd6b3ff;
const TORCH = 0xffb36b;

type DecorView = {
  decor: MapDecor;
  visual: DecorVisual;
  signature: string;
  root: Container;
  /** Door leaf, gate bars, portal ring or spawn rune - the moving part. */
  moving: Sprite | null;
  outline: Graphics;
  light: Sprite | null;
  openness?: OpennessMotion;
  phase: number;
};

const BASE_PART: Partial<Record<DecorVisual, DecorPart>> = {
  archway: 'archway',
  barrel: 'barrel',
  boulder: 'boulder',
  bush: 'bush',
  chest: 'chest',
  crate: 'crate',
  door: 'door_frame',
  gate: 'gate_frame',
  stairs: 'stairs',
};

const MOVING_PART: Partial<Record<DecorVisual, DecorPart>> = {
  door: 'door_leaf',
  gate: 'gate_bars',
  portal: 'portal_ring',
  spawn: 'spawn_rune',
};

export class PixiDecorLayer {
  readonly root = new Container();
  /** Additive light from torches and portals; the renderer adds it to its light pass. */
  readonly lights = new Container();
  private readonly views = new Map<string, DecorView>();
  private readonly textures = new Map<DecorPart, Texture>();

  constructor(
    private readonly lightTexture: Texture,
    private readonly art: MapArt | null = null,
  ) {}

  sync(decor: MapDecor[], selectedId: string, now: number): void {
    const seen = new Set<string>();

    for (const item of decor) {
      seen.add(item.id);

      const visual = resolveDecorVisual(item);
      const signature = [
        visual,
        item.position.x,
        item.position.y,
        item.footprint.width,
        item.footprint.height,
        item.hidden,
        item.id === selectedId,
        item.light ? `${item.light.brightRadius}/${item.light.dimRadius}` : '-',
      ].join('|');
      let view = this.views.get(item.id);

      if (view && view.visual !== visual) {
        this.removeView(view);
        view = undefined;
      }

      if (!view) {
        view = this.createView(item, visual);
        this.views.set(item.id, view);
      }

      view.decor = item;

      if (hasOpenState(visual)) {
        // Drawn shut exactly when the server says it blocks vision.
        view.openness = retargetOpenness(
          view.openness,
          !item.blocksVision,
          now,
        );
      }

      if (signature !== view.signature) {
        view.signature = signature;
        this.layout(view, item.id === selectedId);
      }
    }

    for (const [id, view] of this.views) {
      if (!seen.has(id)) {
        this.removeView(view);
        this.views.delete(id);
      }
    }
  }

  tick(now: number): void {
    for (const view of this.views.values()) {
      const { moving } = view;
      const width = view.decor.footprint.width * TILE_PX;
      const height = view.decor.footprint.height * TILE_PX;

      if (moving && view.visual === 'door' && view.openness) {
        // Swing about the hinge at the leaf's left end.
        moving.rotation = -sampleOpenness(view.openness, now) * Math.PI * 0.47;
      } else if (moving && view.visual === 'gate' && view.openness) {
        const open = sampleOpenness(view.openness, now);

        moving.position.y = height / 2 - open * height * 0.3;
        moving.alpha = 1 - open * 0.65;
      } else if (moving && view.visual === 'portal') {
        moving.rotation = now * 0.0016 + view.phase;
        moving.scale.set(
          (width / moving.texture.width) *
            (1 + Math.sin(now * 0.004 + view.phase) * 0.05),
        );
      } else if (moving && view.visual === 'spawn') {
        moving.rotation = now * 0.0005 + view.phase;
        moving.alpha = 0.55 + Math.sin(now * 0.003 + view.phase) * 0.25;
      }

      if (view.light) {
        view.light.alpha =
          view.visual === 'portal'
            ? 0.35 + Math.sin(now * 0.004 + view.phase) * 0.08
            : 0.3 +
              Math.sin(now * 0.011 + view.phase) * 0.03 +
              Math.sin(now * 0.023 + view.phase * 2) * 0.02;
      }
    }
  }

  destroy(): void {
    this.root.destroy({ children: true });
    this.lights.destroy({ children: true });
    this.views.clear();

    for (const texture of this.textures.values()) {
      texture.destroy(true);
    }

    this.textures.clear();
  }

  private texture(part: DecorPart): Texture {
    const painted = this.art?.prop(part);

    if (painted) {
      return painted;
    }

    let texture = this.textures.get(part);

    if (!texture) {
      texture = Texture.from(paintDecorPart(part));
      this.textures.set(part, texture);
    }

    return texture;
  }

  private createView(decor: MapDecor, visual: DecorVisual): DecorView {
    const root = new Container();
    const basePart = BASE_PART[visual];
    const movingPart = MOVING_PART[visual];
    const outline = new Graphics();

    if (basePart) {
      root.addChild(new Sprite(this.texture(basePart)));
    }

    const moving = movingPart ? new Sprite(this.texture(movingPart)) : null;

    if (moving) {
      if (visual === 'spawn') {
        moving.blendMode = 'add';
      }

      root.addChild(moving);
    }

    root.addChild(outline);
    this.root.addChild(root);

    return {
      decor,
      light: null,
      moving,
      outline,
      phase: (decor.position.x * 7 + decor.position.y * 13) % 6.28,
      root,
      signature: '',
      visual,
    };
  }

  private layout(view: DecorView, selected: boolean): void {
    const { decor, root, moving, outline } = view;
    const width = decor.footprint.width * TILE_PX;
    const height = decor.footprint.height * TILE_PX;
    const left = decor.position.x * TILE_PX;
    const top = decor.position.y * TILE_PX;

    root.position.set(left, top);

    const base = root.children[0];

    if (base instanceof Sprite && base !== moving) {
      base.width = width;
      base.height = height;
    }

    if (moving) {
      // Relative to the texture, so painted art of any resolution fits.
      const scaleX = width / moving.texture.width;
      const scaleY = height / moving.texture.height;

      if (view.visual === 'door') {
        moving.anchor.set(0.14, 0.5);
        moving.position.set(width * 0.14, height / 2);
        moving.scale.set(scaleX, scaleY);
      } else if (view.visual === 'gate') {
        moving.anchor.set(0.5, 0.5);
        moving.position.set(width / 2, height / 2);
        moving.scale.set(scaleX, scaleY);
      } else {
        moving.anchor.set(0.5);
        moving.position.set(width / 2, height / 2);
        moving.scale.set(scaleX, scaleY);
      }
    }

    // A concealed entity reaches only the GM's view; it is drawn ghosted with
    // a violet edge so the GM can tell at a glance what players cannot see.
    root.alpha = decor.hidden ? 0.5 : 1;
    outline.clear();

    if (selected || decor.hidden) {
      outline.roundRect(3, 3, width - 6, height - 6, TILE_PX * 0.12).stroke({
        alpha: selected ? 1 : 0.8,
        color: selected ? SELECTION : HIDDEN_OUTLINE,
        width: TILE_PX * (selected ? 0.05 : 0.03),
      });
    }

    this.layoutLight(view);
  }

  private layoutLight(view: DecorView): void {
    const { decor } = view;
    const radiusCells =
      view.visual === 'portal'
        ? 1.5
        : decor.light
          ? decor.light.dimRadius + 0.5
          : 0;

    if (radiusCells <= 0) {
      view.light?.destroy();
      view.light = null;
      return;
    }

    if (!view.light) {
      view.light = new Sprite(this.lightTexture);
      view.light.anchor.set(0.5);
      this.lights.addChild(view.light);
    }

    view.light.tint = view.visual === 'portal' ? 0xa070ff : TORCH;
    view.light.position.set(
      (decor.position.x + decor.footprint.width / 2) * TILE_PX,
      (decor.position.y + decor.footprint.height / 2) * TILE_PX,
    );
    view.light.width = radiusCells * 2 * TILE_PX;
    view.light.height = radiusCells * 2 * TILE_PX;
  }

  private removeView(view: DecorView): void {
    view.light?.destroy();
    view.root.destroy({ children: true });
  }
}
