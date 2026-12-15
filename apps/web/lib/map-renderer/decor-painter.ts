/**
 * Procedural top-down art for scene entities: doors, gates, stairs, portals,
 * archways, crates, barrels, chests, bushes, boulders and spawn runes.
 *
 * A stand-in until painted prop art exists, in the same palette and light
 * direction (top-left) as the terrain painter. Each part is painted once per
 * page into a `TILE_PX` canvas.
 */
import { hashCell } from '../tactical-map-render';
import { TILE_PX } from './tile-painter';

export type DecorPart =
  | 'door_frame'
  | 'door_leaf'
  | 'gate_frame'
  | 'gate_bars'
  | 'stairs'
  | 'portal_ring'
  | 'archway'
  | 'crate'
  | 'barrel'
  | 'chest'
  | 'bush'
  | 'boulder'
  | 'spawn_rune';

const S = TILE_PX;

function shadow(ctx: CanvasRenderingContext2D, blur = 10, y = 5) {
  ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
  ctx.shadowBlur = blur;
  ctx.shadowOffsetX = 2;
  ctx.shadowOffsetY = y;
}

function noShadow(ctx: CanvasRenderingContext2D) {
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
}

function woodGrain(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  seed: number,
) {
  ctx.strokeStyle = 'rgba(30, 16, 6, 0.45)';
  ctx.lineWidth = 1;

  for (let line = 0; line < Math.floor(h / 5); line += 1) {
    const ly = y + 3 + line * 5 + hashCell(line, seed, 3) * 2;

    ctx.beginPath();
    ctx.moveTo(x + 2, ly);
    ctx.bezierCurveTo(
      x + w * 0.3,
      ly + 1.5,
      x + w * 0.7,
      ly - 1.5,
      x + w - 2,
      ly,
    );
    ctx.stroke();
  }
}

function stoneBlock(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  const face = ctx.createLinearGradient(x, y, x, y + h);

  face.addColorStop(0, '#6d655b');
  face.addColorStop(1, '#3e3832');
  ctx.fillStyle = face;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = 'rgba(255, 235, 200, 0.18)';
  ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
}

function paintDoorFrame(ctx: CanvasRenderingContext2D) {
  shadow(ctx);
  stoneBlock(ctx, 0, S * 0.36, S * 0.14, S * 0.28);
  stoneBlock(ctx, S * 0.86, S * 0.36, S * 0.14, S * 0.28);
  noShadow(ctx);
  // Threshold.
  ctx.fillStyle = 'rgba(20, 14, 10, 0.55)';
  ctx.fillRect(S * 0.14, S * 0.42, S * 0.72, S * 0.16);
}

/** Drawn spanning the doorway; the renderer swings it about its left edge. */
function paintDoorLeaf(ctx: CanvasRenderingContext2D) {
  const x = S * 0.14;
  const y = S * 0.4;
  const w = S * 0.72;
  const h = S * 0.2;
  const wood = ctx.createLinearGradient(x, y, x, y + h);

  shadow(ctx, 6, 3);
  wood.addColorStop(0, '#8a5a30');
  wood.addColorStop(1, '#4f3118');
  ctx.fillStyle = wood;
  ctx.fillRect(x, y, w, h);
  noShadow(ctx);
  woodGrain(ctx, x, y, w, h, 4);
  // Iron bands and a ring pull.
  ctx.fillStyle = '#2b2a2e';
  ctx.fillRect(x + w * 0.18, y, S * 0.04, h);
  ctx.fillRect(x + w * 0.78, y, S * 0.04, h);
  ctx.strokeStyle = '#c9a25a';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(x + w * 0.62, y + h / 2, S * 0.035, 0, Math.PI * 2);
  ctx.stroke();
}

function paintGateFrame(ctx: CanvasRenderingContext2D) {
  shadow(ctx);
  stoneBlock(ctx, 0, S * 0.3, S * 0.16, S * 0.4);
  stoneBlock(ctx, S * 0.84, S * 0.3, S * 0.16, S * 0.4);
  noShadow(ctx);
}

function paintGateBars(ctx: CanvasRenderingContext2D) {
  shadow(ctx, 4, 3);
  ctx.strokeStyle = '#3a3b42';
  ctx.lineWidth = S * 0.035;

  for (let bar = 0; bar < 7; bar += 1) {
    const x = S * 0.2 + bar * S * 0.1;

    ctx.beginPath();
    ctx.moveTo(x, S * 0.38);
    ctx.lineTo(x, S * 0.62);
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.moveTo(S * 0.16, S * 0.45);
  ctx.lineTo(S * 0.84, S * 0.45);
  ctx.moveTo(S * 0.16, S * 0.55);
  ctx.lineTo(S * 0.84, S * 0.55);
  ctx.stroke();
  noShadow(ctx);
  ctx.strokeStyle = 'rgba(220, 220, 235, 0.35)';
  ctx.lineWidth = 1.5;

  for (let bar = 0; bar < 7; bar += 1) {
    const x = S * 0.2 + bar * S * 0.1 - 1.5;

    ctx.beginPath();
    ctx.moveTo(x, S * 0.39);
    ctx.lineTo(x, S * 0.61);
    ctx.stroke();
  }
}

function paintStairs(ctx: CanvasRenderingContext2D) {
  const steps = 6;

  for (let step = 0; step < steps; step += 1) {
    const y = S * 0.08 + step * ((S * 0.84) / steps);
    const shade = 120 - step * 16;
    const face = ctx.createLinearGradient(0, y, 0, y + (S * 0.84) / steps);

    face.addColorStop(0, `rgb(${shade + 20}, ${shade + 12}, ${shade})`);
    face.addColorStop(1, `rgb(${shade - 30}, ${shade - 34}, ${shade - 38})`);
    ctx.fillStyle = face;
    ctx.fillRect(S * 0.1, y, S * 0.8, (S * 0.84) / steps);
    ctx.fillStyle = 'rgba(255, 240, 210, 0.22)';
    ctx.fillRect(S * 0.1, y, S * 0.8, 2);
  }

  // Descending into darkness.
  const dark = ctx.createLinearGradient(0, S * 0.1, 0, S * 0.92);

  dark.addColorStop(0, 'rgba(0, 0, 0, 0)');
  dark.addColorStop(1, 'rgba(0, 0, 0, 0.55)');
  ctx.fillStyle = dark;
  ctx.fillRect(S * 0.1, S * 0.08, S * 0.8, S * 0.84);
}

function paintPortalRing(ctx: CanvasRenderingContext2D) {
  const c = S / 2;

  for (let arm = 0; arm < 5; arm += 1) {
    ctx.strokeStyle = `rgba(${170 + arm * 12}, ${120 + arm * 20}, 255, ${0.75 - arm * 0.1})`;
    ctx.lineWidth = S * 0.05;
    ctx.beginPath();
    ctx.arc(
      c,
      c,
      S * (0.18 + arm * 0.05),
      (arm * Math.PI * 2) / 5,
      (arm * Math.PI * 2) / 5 + Math.PI * 1.1,
    );
    ctx.stroke();
  }

  const core = ctx.createRadialGradient(c, c, 0, c, c, S * 0.2);

  core.addColorStop(0, 'rgba(255, 255, 255, 0.9)');
  core.addColorStop(1, 'rgba(160, 110, 255, 0)');
  ctx.fillStyle = core;
  ctx.fillRect(0, 0, S, S);
}

function paintArchway(ctx: CanvasRenderingContext2D) {
  shadow(ctx);
  ctx.strokeStyle = '#5c544a';
  ctx.lineWidth = S * 0.12;
  ctx.beginPath();
  ctx.arc(S / 2, S * 0.62, S * 0.32, Math.PI, 0);
  ctx.stroke();
  noShadow(ctx);
  ctx.strokeStyle = 'rgba(255, 235, 200, 0.2)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(S / 2, S * 0.62, S * 0.37, Math.PI, 0);
  ctx.stroke();
}

function paintCrate(ctx: CanvasRenderingContext2D) {
  const p = S * 0.18;
  const w = S - p * 2;

  shadow(ctx);
  ctx.fillStyle = '#7a5530';
  ctx.fillRect(p, p, w, w);
  noShadow(ctx);
  woodGrain(ctx, p, p, w, w, 9);
  ctx.strokeStyle = '#3b2512';
  ctx.lineWidth = S * 0.05;
  ctx.strokeRect(p, p, w, w);
  ctx.beginPath();
  ctx.moveTo(p, p);
  ctx.lineTo(p + w, p + w);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255, 225, 170, 0.25)';
  ctx.lineWidth = 2;
  ctx.strokeRect(p + 3, p + 3, w - 6, w - 6);
}

function paintBarrel(ctx: CanvasRenderingContext2D) {
  const c = S / 2;
  const r = S * 0.32;
  const wood = ctx.createRadialGradient(
    c - r * 0.3,
    c - r * 0.3,
    r * 0.1,
    c,
    c,
    r,
  );

  shadow(ctx);
  wood.addColorStop(0, '#9a6a3a');
  wood.addColorStop(1, '#4a2c14');
  ctx.fillStyle = wood;
  ctx.beginPath();
  ctx.arc(c, c, r, 0, Math.PI * 2);
  ctx.fill();
  noShadow(ctx);
  ctx.strokeStyle = '#2d2c30';
  ctx.lineWidth = S * 0.035;

  for (const ring of [r, r * 0.68]) {
    ctx.beginPath();
    ctx.arc(c, c, ring, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(30, 16, 6, 0.5)';
  ctx.lineWidth = 1.2;

  for (let stave = 0; stave < 8; stave += 1) {
    const angle = (stave / 8) * Math.PI * 2;

    ctx.beginPath();
    ctx.moveTo(c + Math.cos(angle) * r * 0.68, c + Math.sin(angle) * r * 0.68);
    ctx.lineTo(c + Math.cos(angle) * r, c + Math.sin(angle) * r);
    ctx.stroke();
  }
}

function paintChest(ctx: CanvasRenderingContext2D) {
  const x = S * 0.16;
  const y = S * 0.28;
  const w = S * 0.68;
  const h = S * 0.44;
  const lid = ctx.createLinearGradient(x, y, x, y + h);

  shadow(ctx);
  lid.addColorStop(0, '#8b4a28');
  lid.addColorStop(1, '#4d2410');
  ctx.fillStyle = lid;
  ctx.fillRect(x, y, w, h);
  noShadow(ctx);
  woodGrain(ctx, x, y, w, h, 13);
  ctx.fillStyle = '#c9a25a';
  ctx.fillRect(x, y + h * 0.45, w, S * 0.04);
  ctx.fillRect(x + w * 0.15, y, S * 0.035, h);
  ctx.fillRect(x + w * 0.82, y, S * 0.035, h);
  ctx.fillStyle = '#f0d07a';
  ctx.fillRect(x + w / 2 - S * 0.04, y + h * 0.4, S * 0.08, S * 0.1);
}

function paintBush(ctx: CanvasRenderingContext2D) {
  shadow(ctx, 12, 6);

  for (let leaf = 0; leaf < 9; leaf += 1) {
    const angle = (leaf / 9) * Math.PI * 2;
    const x = S / 2 + Math.cos(angle) * S * 0.16;
    const y = S / 2 + Math.sin(angle) * S * 0.16;
    const blob = ctx.createRadialGradient(x - 4, y - 4, 2, x, y, S * 0.17);

    blob.addColorStop(0, '#6fa651');
    blob.addColorStop(1, '#203a1a');
    ctx.fillStyle = blob;
    ctx.beginPath();
    ctx.arc(x, y, S * 0.17, 0, Math.PI * 2);
    ctx.fill();
  }

  noShadow(ctx);
}

function paintBoulder(ctx: CanvasRenderingContext2D) {
  const c = S / 2;
  const rock = ctx.createRadialGradient(c - 12, c - 14, 4, c, c, S * 0.36);

  shadow(ctx, 12, 7);
  rock.addColorStop(0, '#8d877d');
  rock.addColorStop(1, '#34302b');
  ctx.fillStyle = rock;
  ctx.beginPath();

  for (let corner = 0; corner < 9; corner += 1) {
    const angle = (corner / 9) * Math.PI * 2;
    const radius = S * (0.28 + hashCell(corner, 5, 7) * 0.08);
    const px = c + Math.cos(angle) * radius;
    const py = c + Math.sin(angle) * radius;

    if (corner === 0) {
      ctx.moveTo(px, py);
    } else {
      ctx.lineTo(px, py);
    }
  }

  ctx.closePath();
  ctx.fill();
  noShadow(ctx);
}

function paintSpawnRune(ctx: CanvasRenderingContext2D) {
  const c = S / 2;

  ctx.strokeStyle = 'rgba(120, 210, 255, 0.9)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(c, c, S * 0.38, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(c, c, S * 0.3, 0, Math.PI * 2);
  ctx.stroke();

  for (let point = 0; point < 6; point += 1) {
    const angle = (point / 6) * Math.PI * 2;

    ctx.beginPath();
    ctx.moveTo(c + Math.cos(angle) * S * 0.3, c + Math.sin(angle) * S * 0.3);
    ctx.lineTo(
      c + Math.cos(angle + Math.PI * (2 / 3)) * S * 0.3,
      c + Math.sin(angle + Math.PI * (2 / 3)) * S * 0.3,
    );
    ctx.stroke();
  }
}

const painters: Record<DecorPart, (ctx: CanvasRenderingContext2D) => void> = {
  archway: paintArchway,
  barrel: paintBarrel,
  boulder: paintBoulder,
  bush: paintBush,
  chest: paintChest,
  crate: paintCrate,
  door_frame: paintDoorFrame,
  door_leaf: paintDoorLeaf,
  gate_bars: paintGateBars,
  gate_frame: paintGateFrame,
  portal_ring: paintPortalRing,
  spawn_rune: paintSpawnRune,
  stairs: paintStairs,
};

export function paintDecorPart(part: DecorPart): HTMLCanvasElement {
  const canvas = document.createElement('canvas');

  canvas.width = S;
  canvas.height = S;

  const context = canvas.getContext('2d');

  if (context) {
    painters[part](context);
  }

  return canvas;
}
