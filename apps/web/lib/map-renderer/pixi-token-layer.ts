/**
 * Tokens for the WebGL map: one persistent view per token id, so a token that
 * moves is *the same object* gliding to its new cell rather than a new one
 * appearing there. Damage and healing the viewer witnesses get a flash, a
 * shake and a floating number.
 */
import { Container, Graphics, Sprite, Text, Texture } from 'pixi.js';

import {
  getHealthColor,
  getTokenPalette,
  type MapToken,
} from '../tactical-map-render';
import {
  getTokenConditionEffects,
  type TokenConditionEffects,
} from './entity-visuals';
import type { MapArt } from './pixi-art';
import type { MapTextures } from './pixi-textures';
import { TILE_PX } from './tile-painter';
import {
  detectHpChanges,
  getHitIntensity,
  retargetTokenMotion,
  sampleFloatingNumber,
  sampleTokenMotion,
  toFloatingNumber,
  type FloatingNumber,
  type TokenMotion,
} from './token-motion';

const TARGET_COLOR = 0xff8a75;
const TURN_COLOR = 0xffd070;

type TokenView = {
  token: MapToken;
  signature: string;
  motion: TokenMotion;
  hitAt?: number;
  hitKind?: 'damage' | 'heal';
  root: Container;
  shadow: Graphics;
  turnRing: Graphics;
  body: Sprite;
  rings: Graphics;
  label: Text;
  frame: Sprite;
  aura: Graphics;
  pips: Graphics;
  effects: TokenConditionEffects;
};

type FloatingView = {
  floating: FloatingNumber;
  text: Text;
  x: number;
  y: number;
};

function hex(color: string): number {
  return Number.parseInt(color.replace('#', '').slice(0, 6), 16);
}

function radiusOf(token: MapToken): number {
  return (
    (Math.min(token.footprint.width, token.footprint.height) * TILE_PX) / 2 -
    TILE_PX * 0.12
  );
}

function signatureOf(token: MapToken): string {
  return [
    token.kind,
    token.initials,
    token.footprint.width,
    token.footprint.height,
    token.hp ? `${token.hp.current}/${token.hp.max}` : '-',
    token.defeated,
    token.isCurrentTurn,
    token.isTarget,
    token.conditions.join(','),
  ].join('|');
}

export class PixiTokenLayer {
  readonly root = new Container();
  readonly effects = new Container();
  private readonly views = new Map<string, TokenView>();
  private readonly lastHp = new Map<string, number>();
  private floating: FloatingView[] = [];

  constructor(
    private readonly textures: MapTextures,
    private readonly art: MapArt | null = null,
  ) {
    this.root.sortableChildren = true;
  }

  sync(tokens: MapToken[], now: number): void {
    const seen = new Set<string>();

    for (const change of detectHpChanges(this.lastHp, tokens)) {
      const view = this.views.get(change.tokenId);
      const floating = toFloatingNumber(change, now);

      if (view) {
        view.hitAt = now;
        view.hitKind = floating.kind;
        this.spawnFloating(floating, view.token);
      }
    }

    for (const token of tokens) {
      seen.add(token.id);

      let view = this.views.get(token.id);

      if (!view) {
        view = this.createView(token, now);
        this.views.set(token.id, view);
      }

      view.motion = retargetTokenMotion(view.motion, token.position, now);

      const signature = signatureOf(token);

      view.token = token;

      if (signature !== view.signature) {
        view.signature = signature;
        this.redraw(view);
      }

      if (token.hp) {
        this.lastHp.set(token.id, token.hp.current);
      } else {
        this.lastHp.delete(token.id);
      }
    }

    for (const [id, view] of this.views) {
      if (!seen.has(id)) {
        view.root.destroy({ children: true });
        this.views.delete(id);
        this.lastHp.delete(id);
      }
    }
  }

  /** World-space centre of the token whose turn it is, as drawn right now. */
  currentTurnCenter(now: number): { x: number; y: number } | null {
    for (const view of this.views.values()) {
      if (view.token.isCurrentTurn && !view.token.defeated) {
        const at = sampleTokenMotion(view.motion, now);

        return {
          x: (at.x + view.token.footprint.width / 2) * TILE_PX,
          y: (at.y + view.token.footprint.height / 2) * TILE_PX,
        };
      }
    }

    return null;
  }

  tick(now: number): void {
    for (const view of this.views.values()) {
      const at = sampleTokenMotion(view.motion, now);
      const radius = radiusOf(view.token);
      const centerX = (at.x + view.token.footprint.width / 2) * TILE_PX;
      const centerY = (at.y + view.token.footprint.height / 2) * TILE_PX;
      const hit = getHitIntensity(view.hitAt, now);
      const shake =
        view.hitKind === 'damage'
          ? Math.sin(now * 0.09) * hit * TILE_PX * 0.06
          : 0;

      view.root.position.set(centerX + shake, centerY - at.lift * TILE_PX);
      // The shadow stays on the floor while the token steps up off it.
      view.shadow.position.set(0, radius * 0.5 + at.lift * TILE_PX);
      view.shadow.scale.set(1 - at.lift * 1.2);
      view.root.zIndex = centerY;

      if (view.token.isCurrentTurn && !view.token.defeated) {
        const pulse = 0.5 + Math.sin(now * 0.004) * 0.5;

        view.turnRing.alpha = 0.35 + pulse * 0.5;
        view.turnRing.scale.set(1 + pulse * 0.05);
      }

      // Incapacitated creatures are drained of colour; petrified ones turn to
      // stone. A hit flash still shows through either.
      const baseTint = view.effects.petrified
        ? 0xa8a196
        : view.effects.desaturated
          ? 0x8c8c94
          : 0xffffff;

      view.body.tint =
        hit > 0
          ? lerpColor(
              baseTint,
              view.hitKind === 'heal' ? 0x7dffb0 : 0xff5a4a,
              hit,
            )
          : baseTint;

      if (view.effects.aura !== null) {
        const breath = 1 + Math.sin(now * 0.003 + centerX * 0.01) * 0.06;

        view.aura.scale.set(breath);
        view.aura.alpha = 0.7 + Math.sin(now * 0.003) * 0.3;
      }

      if (view.effects.alpha < 1 && !view.token.defeated) {
        // Invisible: a faint shimmer rather than a hard cut-out, so the GM
        // and the creature's own player can still find it.
        view.root.alpha =
          view.effects.alpha + Math.sin(now * 0.006 + centerY * 0.01) * 0.1;
      }
    }

    this.floating = this.floating.filter((item) => {
      const sample = sampleFloatingNumber(item.floating, now);

      if (!sample) {
        item.text.destroy();
        return false;
      }

      item.text.position.set(item.x, item.y - sample.rise * TILE_PX);
      item.text.alpha = sample.alpha;
      item.text.scale.set(sample.scale);

      return true;
    });
  }

  destroy(): void {
    this.root.destroy({ children: true });
    this.effects.destroy({ children: true });
    this.views.clear();
  }

  private createView(token: MapToken, now: number): TokenView {
    const root = new Container();
    const shadow = new Graphics();
    const turnRing = new Graphics();
    const body = new Sprite(this.textures.token(token.kind));
    const rings = new Graphics();
    const aura = new Graphics();
    const pips = new Graphics();
    const label = new Text({
      style: {
        fill: 0xf6efe4,
        fontFamily: 'ui-sans-serif, system-ui, sans-serif',
        fontSize: 44,
        fontWeight: '800',
        stroke: { color: 0x000000, width: 5 },
      },
      text: '',
    });

    body.anchor.set(0.5);
    label.anchor.set(0.5);
    label.resolution = 2;
    // A painted rim, when the art pack has one for this kind of token.
    const frame = new Sprite(Texture.EMPTY);

    frame.anchor.set(0.5);
    root.addChild(shadow, aura, turnRing, body, frame, rings, label, pips);
    this.root.addChild(root);

    const view: TokenView = {
      aura,
      body,
      effects: getTokenConditionEffects(token.conditions),
      frame,
      label,
      motion: retargetTokenMotion(undefined, token.position, now),
      pips,
      rings,
      root,
      shadow,
      signature: '',
      token,
      turnRing,
    };

    return view;
  }

  private redraw(view: TokenView): void {
    const { token } = view;
    const palette = getTokenPalette(token.kind);
    const radius = radiusOf(token);

    const effects = getTokenConditionEffects(token.conditions);

    view.effects = effects;
    view.body.texture = this.textures.token(token.kind);
    view.body.width = radius * 2;
    // Prone: the figure lies down - squashed and tipped over.
    view.body.height = radius * 2 * (effects.prone ? 0.62 : 1);
    view.body.rotation = effects.prone ? -0.45 : 0;

    const frameArt = this.art?.tokenFrame(token.kind) ?? null;

    view.frame.visible = frameArt !== null;

    if (frameArt) {
      view.frame.texture = frameArt;
      view.frame.setSize(
        radius * 2.3,
        radius * 2.3 * (effects.prone ? 0.62 : 1),
      );
      view.frame.rotation = view.body.rotation;
    }
    view.root.alpha = (token.defeated ? 0.45 : 1) * effects.alpha;

    view.aura.clear();

    if (effects.aura !== null && !token.defeated) {
      view.aura
        .circle(0, 0, radius * 1.32)
        .fill({ alpha: 0.28, color: effects.aura })
        .circle(0, 0, radius * 1.32)
        .stroke({ alpha: 0.6, color: effects.aura, width: TILE_PX * 0.025 });
    }

    // Condition pips ride an arc above the token: one colour per condition,
    // plus a white pip when there are more than fit. The names themselves are
    // in the panels and the cell's accessible label, in the reader's language.
    view.pips.clear();

    const pipColors = [
      ...effects.pips,
      ...(effects.overflow > 0 ? [0xffffff] : []),
    ];
    const pipRadius = TILE_PX * 0.07;

    pipColors.forEach((color, index) => {
      const spread = (pipColors.length - 1) / 2;
      const angle = -Math.PI / 2 + (index - spread) * 0.42;
      const distance = radius + TILE_PX * 0.13;

      view.pips
        .circle(
          Math.cos(angle) * distance,
          Math.sin(angle) * distance,
          pipRadius,
        )
        .fill({ color })
        .stroke({ color: 0x120e0a, width: TILE_PX * 0.02 });
    });

    view.shadow
      .clear()
      .ellipse(0, 0, radius * 0.95, radius * 0.42)
      .fill({ alpha: 0.55, color: 0x000000 });

    view.turnRing.clear();
    view.turnRing.visible = token.isCurrentTurn && !token.defeated;

    if (view.turnRing.visible) {
      view.turnRing
        .circle(0, 0, radius + TILE_PX * 0.12)
        .stroke({ color: TURN_COLOR, width: TILE_PX * 0.07 });
    }

    view.rings
      .clear()
      .circle(0, 0, radius)
      .stroke({
        color: token.isTarget ? TARGET_COLOR : hex(palette.ring),
        width: TILE_PX * (token.isTarget ? 0.07 : 0.05),
      });

    if (token.isTarget) {
      // Reticle ticks outside the ring, so a target reads even at a glance.
      for (let quarter = 0; quarter < 4; quarter += 1) {
        const angle = (quarter * Math.PI) / 2;
        const inner = radius + TILE_PX * 0.08;
        const outer = radius + TILE_PX * 0.2;

        view.rings
          .moveTo(Math.cos(angle) * inner, Math.sin(angle) * inner)
          .lineTo(Math.cos(angle) * outer, Math.sin(angle) * outer);
      }

      view.rings.stroke({ color: TARGET_COLOR, width: TILE_PX * 0.05 });
    }

    if (token.hp && token.hp.max > 0 && !token.defeated) {
      const ratio = Math.min(1, Math.max(0, token.hp.current / token.hp.max));

      const hpRadius = radius + TILE_PX * 0.02;

      // An arc continues the current path unless it starts a new one; without
      // this move it would draw a chord from the previous ring or reticle.
      view.rings
        .moveTo(0, -hpRadius)
        .arc(0, 0, hpRadius, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio)
        .stroke({ color: hex(getHealthColor(ratio)), width: TILE_PX * 0.055 });
    }

    if (token.defeated) {
      const arm = radius * 0.55;

      view.rings
        .moveTo(-arm, -arm)
        .lineTo(arm, arm)
        .moveTo(arm, -arm)
        .lineTo(-arm, arm)
        .stroke({ color: 0xf2d5d5, width: TILE_PX * 0.05 });
    }

    view.label.text = token.initials;
    view.label.style.fontSize = Math.round(radius * 0.85);
  }

  private spawnFloating(floating: FloatingNumber, token: MapToken): void {
    const text = new Text({
      style: {
        fill: floating.kind === 'damage' ? 0xff6b5b : 0x7dffb0,
        fontFamily: 'ui-sans-serif, system-ui, sans-serif',
        fontSize: 56,
        fontWeight: '900',
        stroke: { color: 0x120808, width: 8 },
      },
      text: floating.text,
    });
    const x = (token.position.x + token.footprint.width / 2) * TILE_PX;
    const y = token.position.y * TILE_PX;

    text.anchor.set(0.5, 1);
    text.resolution = 2;
    text.position.set(x, y);
    this.effects.addChild(text);
    this.floating.push({ floating, text, x, y });
  }
}

function lerpColor(from: number, to: number, t: number): number {
  const channel = (shift: number) => {
    const a = (from >> shift) & 255;
    const b = (to >> shift) & 255;

    return Math.round(a + (b - a) * t) << shift;
  };

  return channel(16) | channel(8) | channel(0);
}
