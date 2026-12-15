import type { SceneTerrainTile } from '@dnd/protocol';

import {
  getTileStyle,
  getTokenPalette,
  type MapDecorKind,
  type MapTokenKind,
} from './tactical-map-render';

// Procedural art for the Pixi game board. Every painter draws into a plain 2D
// canvas context, so the art is generated at runtime with no binary assets and
// no third-party licence to carry. Swapping in a hand-made sprite pack later
// only means replacing the textures the renderer builds from these painters.

export const TILE_TEXTURE_SIZE = 128;
export const TILE_VARIANTS = 4;
/** Extra height, as a fraction of a cell, that a raised wall face lifts by. */
export const WALL_LIFT = 0.28;

type Rng = () => number;

function createRng(seed: number): Rng {
  let state = seed >>> 0;

  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;

    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);

    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function tileSeed(tile: SceneTerrainTile, variant: number): number {
  let hash = 2166136261;

  for (const char of `${tile}:${variant}`) {
    hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  }

  return hash >>> 0;
}

function speckle(
  ctx: CanvasRenderingContext2D,
  rng: Rng,
  size: number,
  color: string,
  count: number,
  maxRadius: number,
  alpha: number,
): void {
  ctx.fillStyle = color;
  ctx.globalAlpha = alpha;

  for (let index = 0; index < count; index += 1) {
    ctx.beginPath();
    ctx.arc(
      rng() * size,
      rng() * size,
      0.6 + rng() * maxRadius,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }

  ctx.globalAlpha = 1;
}

function crack(
  ctx: CanvasRenderingContext2D,
  rng: Rng,
  size: number,
  color: string,
): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.4;
  ctx.globalAlpha = 0.55;
  ctx.beginPath();

  let x = rng() * size;
  let y = rng() * size;

  ctx.moveTo(x, y);

  for (let step = 0; step < 5; step += 1) {
    x += (rng() - 0.5) * size * 0.3;
    y += (rng() - 0.2) * size * 0.25;
    ctx.lineTo(x, y);
  }

  ctx.stroke();
  ctx.globalAlpha = 1;
}

/** One floor/liquid tile, `TILE_TEXTURE_SIZE` square. Walls use `paintWall`. */
export function paintFloorTile(
  ctx: CanvasRenderingContext2D,
  tile: SceneTerrainTile,
  variant: number,
): void {
  const size = TILE_TEXTURE_SIZE;
  const style = getTileStyle(tile);
  const rng = createRng(tileSeed(tile, variant));

  const base = ctx.createLinearGradient(0, 0, size, size);

  base.addColorStop(0, style.light);
  base.addColorStop(0.45, style.base);
  base.addColorStop(1, style.shade);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);
  // Flatten the gradient: it only exists to stop tiles reading as flat paint.
  ctx.globalAlpha = 0.55;
  ctx.fillStyle = style.base;
  ctx.fillRect(0, 0, size, size);
  ctx.globalAlpha = 1;

  switch (tile) {
    case 'stone':
    case 'flagstone':
    case 'rubble': {
      if (tile !== 'rubble') {
        // Slab seams.
        ctx.strokeStyle = style.shade;
        ctx.lineWidth = 3;
        ctx.globalAlpha = 0.6;
        ctx.strokeRect(1.5, 1.5, size - 3, size - 3);
        ctx.globalAlpha = 0.35;
        ctx.beginPath();
        const seam = size * (0.35 + rng() * 0.3);

        ctx.moveTo(seam, 0);
        ctx.lineTo(seam + (rng() - 0.5) * 12, size);
        ctx.stroke();
        ctx.globalAlpha = 1;
        // Top-left bevel catch-light.
        ctx.strokeStyle = style.light;
        ctx.globalAlpha = 0.35;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(4, size - 5);
        ctx.lineTo(4, 4);
        ctx.lineTo(size - 5, 4);
        ctx.stroke();
        ctx.globalAlpha = 1;
      } else {
        for (let index = 0; index < 9; index += 1) {
          const cx = rng() * size;
          const cy = rng() * size;
          const r = 6 + rng() * 14;

          ctx.fillStyle = rng() > 0.5 ? style.light : style.shade;
          ctx.globalAlpha = 0.7;
          ctx.beginPath();
          for (let point = 0; point < 6; point += 1) {
            const angle = (point / 6) * Math.PI * 2 + rng() * 0.6;
            const radius = r * (0.65 + rng() * 0.5);

            ctx.lineTo(
              cx + Math.cos(angle) * radius,
              cy + Math.sin(angle) * radius,
            );
          }
          ctx.closePath();
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }

      speckle(ctx, rng, size, style.speckle, 26, 2.2, 0.45);

      if (rng() > 0.55) {
        crack(ctx, rng, size, style.shade);
      }

      break;
    }
    case 'wood': {
      const plankHeight = size / 4;

      for (let plank = 0; plank < 4; plank += 1) {
        const top = plank * plankHeight;
        const tint = rng();

        ctx.fillStyle = tint > 0.5 ? style.light : style.base;
        ctx.globalAlpha = 0.28 + tint * 0.2;
        ctx.fillRect(0, top, size, plankHeight);
        ctx.globalAlpha = 0.85;
        ctx.fillStyle = style.shade;
        ctx.fillRect(0, top + plankHeight - 2.5, size, 2.5);
        ctx.globalAlpha = 0.3;
        ctx.strokeStyle = style.shade;
        ctx.lineWidth = 1;

        for (let grain = 0; grain < 3; grain += 1) {
          const gy = top + 6 + rng() * (plankHeight - 12);

          ctx.beginPath();
          ctx.moveTo(0, gy);
          ctx.bezierCurveTo(size * 0.3, gy + 3, size * 0.6, gy - 3, size, gy);
          ctx.stroke();
        }

        ctx.globalAlpha = 1;
        // Nails.
        ctx.fillStyle = style.shade;
        ctx.beginPath();
        ctx.arc(8, top + plankHeight / 2, 1.8, 0, Math.PI * 2);
        ctx.arc(size - 8, top + plankHeight / 2, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }

      break;
    }
    case 'dirt':
    case 'sand': {
      speckle(ctx, rng, size, style.speckle, 70, 2.8, 0.4);
      speckle(ctx, rng, size, style.shade, 40, 2.2, 0.35);
      break;
    }
    case 'grass': {
      speckle(ctx, rng, size, style.shade, 30, 3, 0.3);
      ctx.lineCap = 'round';

      for (let blade = 0; blade < 46; blade += 1) {
        const bx = rng() * size;
        const by = rng() * size;
        const lean = (rng() - 0.5) * 8;

        ctx.strokeStyle = rng() > 0.5 ? style.speckle : style.light;
        ctx.globalAlpha = 0.55;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(bx + lean, by - 7 - rng() * 8);
        ctx.stroke();
      }

      ctx.globalAlpha = 1;
      break;
    }
    case 'water':
    case 'deep_water': {
      ctx.strokeStyle = style.speckle;
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';

      for (let ripple = 0; ripple < 5; ripple += 1) {
        const ry = 12 + ripple * 24 + rng() * 8;
        const rx = rng() * size * 0.5;

        ctx.globalAlpha = 0.18 + rng() * 0.18;
        ctx.beginPath();
        ctx.moveTo(rx, ry);
        ctx.quadraticCurveTo(rx + 18, ry - 5, rx + 36, ry);
        ctx.quadraticCurveTo(rx + 54, ry + 5, rx + 72, ry);
        ctx.stroke();
      }

      ctx.globalAlpha = 1;
      break;
    }
    case 'ice': {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.globalAlpha = 0.22;

      for (let streak = 0; streak < 4; streak += 1) {
        const sx = rng() * size;

        ctx.beginPath();
        ctx.moveTo(sx, 0);
        ctx.lineTo(sx + 30 + rng() * 30, size);
        ctx.stroke();
      }

      ctx.globalAlpha = 1;
      crack(ctx, rng, size, style.speckle);
      break;
    }
    case 'lava': {
      // Dark crust over a glowing body: cracks carry the light.
      ctx.fillStyle = style.shade;
      ctx.globalAlpha = 0.5;

      for (let crust = 0; crust < 6; crust += 1) {
        ctx.beginPath();
        ctx.arc(rng() * size, rng() * size, 10 + rng() * 14, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = style.speckle;
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';

      for (let vein = 0; vein < 4; vein += 1) {
        ctx.beginPath();
        let vx = rng() * size;
        let vy = rng() * size;

        ctx.moveTo(vx, vy);

        for (let step = 0; step < 4; step += 1) {
          vx += (rng() - 0.5) * 40;
          vy += (rng() - 0.5) * 40;
          ctx.lineTo(vx, vy);
        }

        ctx.stroke();
      }

      ctx.globalAlpha = 1;
      break;
    }
    case 'chasm':
    case 'void': {
      const depth = ctx.createRadialGradient(
        size / 2,
        size / 2,
        size * 0.1,
        size / 2,
        size / 2,
        size * 0.8,
      );

      depth.addColorStop(0, 'rgba(0,0,0,0.85)');
      depth.addColorStop(1, 'rgba(0,0,0,0.2)');
      ctx.fillStyle = depth;
      ctx.fillRect(0, 0, size, size);
      break;
    }
    default: {
      speckle(ctx, rng, size, style.speckle, 30, 2, 0.4);
    }
  }

  // Soft inner edge so the grid still reads without a harsh line.
  ctx.strokeStyle = 'rgba(0,0,0,0.38)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, size - 2, size - 2);
}

/** Raised wall block: `size` wide, `size * (1 + WALL_LIFT)` tall. */
export function paintWall(
  ctx: CanvasRenderingContext2D,
  tile: SceneTerrainTile,
  variant: number,
): void {
  const size = TILE_TEXTURE_SIZE;
  const lift = Math.round(size * WALL_LIFT);
  const style = getTileStyle(tile);
  const rng = createRng(tileSeed(tile, variant));

  // Front face (bottom `size` px minus top face): darker.
  const faceTop = lift;
  const face = ctx.createLinearGradient(0, faceTop, 0, faceTop + size);

  face.addColorStop(0, style.base);
  face.addColorStop(1, style.shade);
  ctx.fillStyle = face;
  ctx.fillRect(0, faceTop, size, size);

  if (tile === 'wall_brick') {
    const rows = 5;
    const rowHeight = size / rows;

    ctx.strokeStyle = style.shade;
    ctx.lineWidth = 2.5;

    for (let row = 0; row < rows; row += 1) {
      const y = faceTop + row * rowHeight;
      const offset = row % 2 === 0 ? 0 : size / 4;

      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size, y);
      ctx.stroke();

      for (let x = offset; x < size; x += size / 2) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, y + rowHeight);
        ctx.stroke();
      }

      ctx.fillStyle = style.light;
      ctx.globalAlpha = 0.08 + rng() * 0.1;
      ctx.fillRect(0, y + 2, size, rowHeight * 0.35);
      ctx.globalAlpha = 1;
    }
  } else {
    speckle(ctx, rng, size, style.speckle, 18, 2.4, 0.4);
    ctx.fillStyle = style.shade;
    ctx.globalAlpha = 0.3;

    for (let block = 0; block < 3; block += 1) {
      ctx.fillRect(rng() * size * 0.7, faceTop + rng() * size * 0.8, 24, 3);
    }

    ctx.globalAlpha = 1;
  }

  // Top face: the lit cap.
  const cap = ctx.createLinearGradient(0, 0, 0, lift + 6);

  cap.addColorStop(0, style.light);
  cap.addColorStop(1, style.base);
  ctx.fillStyle = cap;
  ctx.fillRect(0, 0, size, lift);
  speckle(ctx, rng, size, style.speckle, 10, 2, 0.3);
  ctx.fillStyle = 'rgba(255, 235, 200, 0.22)';
  ctx.fillRect(0, 0, size, 3);
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.fillRect(0, lift - 2, size, 4);
}

/** Soft shadow cast by a wall onto the floor cell below it. */
export function paintWallShadow(ctx: CanvasRenderingContext2D): void {
  const size = TILE_TEXTURE_SIZE;
  const gradient = ctx.createLinearGradient(0, 0, 0, size);

  gradient.addColorStop(0, 'rgba(0,0,0,0.55)');
  gradient.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
}

export function paintGlow(
  ctx: CanvasRenderingContext2D,
  color: [number, number, number],
): void {
  const size = TILE_TEXTURE_SIZE * 2;
  const gradient = ctx.createRadialGradient(
    size / 2,
    size / 2,
    0,
    size / 2,
    size / 2,
    size / 2,
  );
  const [r, g, b] = color;

  gradient.addColorStop(0, `rgba(${r},${g},${b},1)`);
  gradient.addColorStop(0.35, `rgba(${r},${g},${b},0.45)`);
  gradient.addColorStop(1, `rgba(${r},${g},${b},0)`);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
}

export function paintVignette(ctx: CanvasRenderingContext2D): void {
  const size = 256;
  const gradient = ctx.createRadialGradient(
    size / 2,
    size / 2,
    size * 0.28,
    size / 2,
    size / 2,
    size * 0.72,
  );

  gradient.addColorStop(0, 'rgba(0,0,0,0)');
  gradient.addColorStop(1, 'rgba(0,0,0,0.78)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
}

export function paintFlame(ctx: CanvasRenderingContext2D): void {
  const size = TILE_TEXTURE_SIZE;
  const gradient = ctx.createRadialGradient(
    size / 2,
    size * 0.68,
    2,
    size / 2,
    size * 0.6,
    size * 0.42,
  );

  gradient.addColorStop(0, 'rgba(255,244,190,1)');
  gradient.addColorStop(0.3, 'rgba(255,170,60,0.9)');
  gradient.addColorStop(0.7, 'rgba(220,70,20,0.45)');
  gradient.addColorStop(1, 'rgba(160,30,10,0)');
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.moveTo(size / 2, size * 0.04);
  ctx.bezierCurveTo(
    size * 0.9,
    size * 0.4,
    size * 0.85,
    size * 0.95,
    size / 2,
    size * 0.96,
  );
  ctx.bezierCurveTo(
    size * 0.15,
    size * 0.95,
    size * 0.1,
    size * 0.4,
    size / 2,
    size * 0.04,
  );
  ctx.fill();
}

export const TOKEN_TEXTURE_WIDTH = 128;
export const TOKEN_TEXTURE_HEIGHT = 160;

function outline(
  ctx: CanvasRenderingContext2D,
  color = 'rgba(8,5,3,0.9)',
): void {
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = color;
  ctx.lineJoin = 'round';
  ctx.stroke();
}

/**
 * A standee-style figure: cloaked body, head, and a kind-specific silhouette
 * cue (helm and sword for players, shield for allies, horns for monsters, hat
 * for NPCs). The figure stands so its feet sit near the bottom-centre.
 */
export function paintTokenFigure(
  ctx: CanvasRenderingContext2D,
  kind: MapTokenKind,
): void {
  const palette = getTokenPalette(kind);
  const w = TOKEN_TEXTURE_WIDTH;
  const h = TOKEN_TEXTURE_HEIGHT;
  const cx = w / 2;

  // Cloak / body.
  const body = ctx.createLinearGradient(0, h * 0.3, 0, h * 0.95);

  body.addColorStop(0, palette.fillLight);
  body.addColorStop(1, palette.fill);
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(cx - 20, h * 0.4);
  ctx.quadraticCurveTo(cx - 44, h * 0.7, cx - 38, h * 0.93);
  ctx.quadraticCurveTo(cx, h * 0.99, cx + 38, h * 0.93);
  ctx.quadraticCurveTo(cx + 44, h * 0.7, cx + 20, h * 0.4);
  ctx.closePath();
  ctx.fill();
  outline(ctx);

  // Belt / trim.
  ctx.strokeStyle = palette.ring;
  ctx.lineWidth = 3;
  ctx.globalAlpha = 0.7;
  ctx.beginPath();
  ctx.moveTo(cx - 29, h * 0.68);
  ctx.quadraticCurveTo(cx, h * 0.73, cx + 29, h * 0.68);
  ctx.stroke();
  ctx.globalAlpha = 1;

  // Kind-specific back/side props, drawn before the head.
  if (kind === 'player') {
    ctx.save();
    ctx.translate(cx + 38, h * 0.62);
    ctx.rotate(0.35);
    ctx.fillStyle = '#d7dbe2';
    ctx.fillRect(-3, -34, 6, 46);
    ctx.fillStyle = '#8b6a2e';
    ctx.fillRect(-11, 8, 22, 5);
    ctx.fillRect(-3, 12, 6, 12);
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(8,5,3,0.9)';
    ctx.strokeRect(-3, -34, 6, 46);
    ctx.restore();
  } else if (kind === 'ally') {
    ctx.fillStyle = palette.ring;
    ctx.beginPath();
    ctx.moveTo(cx - 52, h * 0.55);
    ctx.lineTo(cx - 24, h * 0.55);
    ctx.lineTo(cx - 24, h * 0.72);
    ctx.quadraticCurveTo(cx - 38, h * 0.82, cx - 52, h * 0.72);
    ctx.closePath();
    ctx.fill();
    outline(ctx);
    ctx.fillStyle = palette.fill;
    ctx.fillRect(cx - 40, h * 0.58, 4, 22);
  } else if (kind === 'monster') {
    // Claws.
    ctx.fillStyle = '#e8dccb';

    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(cx + side * 44, h * 0.66);
      ctx.lineTo(cx + side * 56, h * 0.78);
      ctx.lineTo(cx + side * 40, h * 0.74);
      ctx.closePath();
      ctx.fill();
      outline(ctx);
    }
  }

  // Head.
  const headY = h * 0.28;
  const head = ctx.createRadialGradient(cx - 6, headY - 8, 3, cx, headY, 28);

  head.addColorStop(0, kind === 'monster' ? '#b5683f' : '#f2cfa6');
  head.addColorStop(1, kind === 'monster' ? '#6b2a1c' : '#c79566');
  ctx.fillStyle = head;
  ctx.beginPath();
  ctx.arc(cx, headY, 25, 0, Math.PI * 2);
  ctx.fill();
  outline(ctx);

  // Face cue: eyes.
  ctx.fillStyle = kind === 'monster' ? '#ffe27a' : '#2a1b10';

  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(
      cx + side * 9,
      headY + 1,
      3.2,
      kind === 'monster' ? 2 : 3.6,
      0,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }

  // Headgear.
  ctx.fillStyle = palette.fill;

  if (kind === 'player' || kind === 'ally') {
    ctx.beginPath();
    ctx.arc(cx, headY - 2, 27, Math.PI * 1.05, Math.PI * 1.95);
    ctx.lineTo(cx + 22, headY - 4);
    ctx.lineTo(cx - 22, headY - 4);
    ctx.closePath();
    ctx.fill();
    outline(ctx);
    ctx.fillStyle = palette.ring;
    ctx.fillRect(cx - 3, headY - 28, 6, 14);
  } else if (kind === 'monster') {
    ctx.fillStyle = '#efe3cf';

    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(cx + side * 16, headY - 16);
      ctx.quadraticCurveTo(
        cx + side * 38,
        headY - 20,
        cx + side * 34,
        headY - 44,
      );
      ctx.quadraticCurveTo(
        cx + side * 26,
        headY - 28,
        cx + side * 8,
        headY - 22,
      );
      ctx.closePath();
      ctx.fill();
      outline(ctx);
    }
  } else {
    // Pointed hat.
    ctx.beginPath();
    ctx.moveTo(cx - 30, headY - 12);
    ctx.lineTo(cx + 30, headY - 12);
    ctx.lineTo(cx + 4, headY - 52);
    ctx.closePath();
    ctx.fill();
    outline(ctx);
  }

  // Rim light on the left edge sells the standee as lit by the scene.
  ctx.strokeStyle = 'rgba(255,240,210,0.35)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx - 36, h * 0.52);
  ctx.quadraticCurveTo(cx - 40, h * 0.75, cx - 35, h * 0.9);
  ctx.stroke();
}

export const DECOR_TEXTURE_SIZE = 128;

export function paintDecor(
  ctx: CanvasRenderingContext2D,
  kind: MapDecorKind,
  seed: number,
): void {
  const s = DECOR_TEXTURE_SIZE;
  const rng = createRng(seed);

  ctx.lineJoin = 'round';

  switch (kind) {
    case 'object': {
      // Banded crate.
      const wood = ctx.createLinearGradient(0, 18, 0, s - 14);

      wood.addColorStop(0, '#9a6c3a');
      wood.addColorStop(1, '#5e3f20');
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      ctx.beginPath();
      ctx.ellipse(s / 2, s - 16, 46, 12, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = wood;
      ctx.fillRect(22, 26, 84, 78);
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = 'rgba(8,5,3,0.9)';
      ctx.strokeRect(22, 26, 84, 78);
      ctx.strokeStyle = '#2d1c0e';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(22, 26);
      ctx.lineTo(106, 104);
      ctx.moveTo(106, 26);
      ctx.lineTo(22, 104);
      ctx.stroke();
      ctx.fillStyle = '#c6a463';
      ctx.fillRect(22, 26, 84, 8);
      ctx.fillRect(22, 96, 84, 8);
      break;
    }
    case 'terrain': {
      // Boulder cluster / shrub.
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      ctx.beginPath();
      ctx.ellipse(s / 2, s - 18, 48, 13, 0, 0, Math.PI * 2);
      ctx.fill();

      for (let blob = 0; blob < 7; blob += 1) {
        const bx = 28 + rng() * 72;
        const by = 40 + rng() * 52;
        const br = 18 + rng() * 14;
        const g = ctx.createRadialGradient(bx - 5, by - 6, 2, bx, by, br);

        g.addColorStop(0, '#6aa05a');
        g.addColorStop(1, '#2c4a2a');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(bx, by, br, 0, Math.PI * 2);
        ctx.fill();
        outline(ctx, 'rgba(8,16,6,0.75)');
      }

      break;
    }
    case 'spawn': {
      ctx.strokeStyle = '#6cc4f5';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(s / 2, s / 2, 40, 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(s / 2, s / 2, 28, 0, Math.PI * 2);
      ctx.stroke();

      for (let ray = 0; ray < 4; ray += 1) {
        ctx.save();
        ctx.translate(s / 2, s / 2);
        ctx.rotate((ray * Math.PI) / 2 + Math.PI / 4);
        ctx.fillStyle = '#9fe0ff';
        ctx.beginPath();
        ctx.moveTo(0, -22);
        ctx.lineTo(6, 0);
        ctx.lineTo(0, 22);
        ctx.lineTo(-6, 0);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      break;
    }
    case 'transition': {
      const portal = ctx.createRadialGradient(
        s / 2,
        s / 2,
        4,
        s / 2,
        s / 2,
        54,
      );

      portal.addColorStop(0, 'rgba(240,220,255,0.95)');
      portal.addColorStop(0.4, 'rgba(160,100,230,0.8)');
      portal.addColorStop(1, 'rgba(70,30,130,0)');
      ctx.fillStyle = portal;
      ctx.fillRect(0, 0, s, s);
      ctx.strokeStyle = 'rgba(235,210,255,0.85)';
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';

      for (let arc = 0; arc < 3; arc += 1) {
        ctx.beginPath();
        ctx.arc(s / 2, s / 2, 16 + arc * 11, arc, arc + 2.4);
        ctx.stroke();
      }

      break;
    }
  }
}
