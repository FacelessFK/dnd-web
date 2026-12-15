/**
 * Procedural tile art, painted once per page into canvases the WebGL renderer
 * uploads as textures.
 *
 * This is the stand-in until painted tile art exists. Each tile is tileable
 * (its noise wraps at the tile edge), comes in several variants so a floor
 * does not repeat visibly, and is painted from the same palette the Canvas 2D
 * renderer uses so both renderers agree on what a tile *is*.
 */
import type { SceneTerrainTile } from '@dnd/protocol';

import {
  getTileStyle,
  hashCell,
  tacticalTileStyles,
} from '../tactical-map-render';

/** Texture pixels per map cell. */
export const TILE_PX = 128;
export const TILE_VARIANTS = 4;
/** Animation frames for liquid surfaces. */
export const LIQUID_FRAMES = 12;
/** Height of a raised tile's lifted top face, in texture pixels. */
export const RAISED_DEPTH_PX = Math.round(TILE_PX * 0.2);

export const PAINTED_TILES = Object.keys(
  tacticalTileStyles,
) as SceneTerrainTile[];

type Rgb = [number, number, number];

function parseHex(hex: string): Rgb {
  const value = Number.parseInt(hex.slice(1), 16);

  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

function rgba(color: Rgb, alpha = 1): string {
  return `rgba(${Math.round(color[0])}, ${Math.round(color[1])}, ${Math.round(color[2])}, ${alpha})`;
}

/** Tileable value noise: lattice coordinates wrap at `period`. */
function periodicNoise(
  x: number,
  y: number,
  period: number,
  seed: number,
): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const wrap = (value: number) => ((value % period) + period) % period;
  const corner = (cx: number, cy: number) => hashCell(wrap(cx), wrap(cy), seed);
  const top = corner(x0, y0) + (corner(x0 + 1, y0) - corner(x0, y0)) * sx;
  const bottom =
    corner(x0, y0 + 1) + (corner(x0 + 1, y0 + 1) - corner(x0, y0 + 1)) * sx;

  return top + (bottom - top) * sy;
}

/** Fractal noise in 0..1 sampled at texture pixel (px, py). */
function fbm(px: number, py: number, seed: number, octaves = 4): number {
  let amplitude = 0.5;
  let total = 0;
  let norm = 0;
  let period = 4;

  for (let octave = 0; octave < octaves; octave += 1) {
    total +=
      periodicNoise(
        (px / TILE_PX) * period,
        (py / TILE_PX) * period,
        period,
        seed + octave * 101,
      ) * amplitude;
    norm += amplitude;
    amplitude *= 0.5;
    period *= 2;
  }

  return total / norm;
}

/** Fills the tile with palette-mapped fractal noise. */
function paintNoiseField(
  context: CanvasRenderingContext2D,
  tile: SceneTerrainTile,
  seed: number,
  contrast: number,
): void {
  const style = getTileStyle(tile);
  const shade = parseHex(style.shade);
  const base = parseHex(style.base);
  const light = parseHex(style.light);
  const image = context.createImageData(TILE_PX, TILE_PX);

  for (let py = 0; py < TILE_PX; py += 1) {
    for (let px = 0; px < TILE_PX; px += 1) {
      const n = (fbm(px, py, seed) - 0.5) * contrast + 0.5;
      const color =
        n < 0.5 ? mix(shade, base, n / 0.5) : mix(base, light, (n - 0.5) / 0.5);
      const offset = (py * TILE_PX + px) * 4;

      image.data[offset] = color[0];
      image.data[offset + 1] = color[1];
      image.data[offset + 2] = color[2];
      image.data[offset + 3] = 255;
    }
  }

  context.putImageData(image, 0, 0);
}

function scatter(
  context: CanvasRenderingContext2D,
  seed: number,
  count: number,
  draw: (x: number, y: number, r: number, index: number) => void,
): void {
  for (let index = 0; index < count; index += 1) {
    draw(
      hashCell(index, seed, 1) * TILE_PX,
      hashCell(index, seed, 2) * TILE_PX,
      hashCell(index, seed, 3),
      index,
    );
  }
}

function strokeJoint(
  context: CanvasRenderingContext2D,
  points: Array<[number, number]>,
  dark: Rgb,
  light: Rgb,
  width: number,
): void {
  for (const [color, dy] of [
    [light, 1.2],
    [dark, 0],
  ] as const) {
    context.beginPath();
    points.forEach(([x, y], index) =>
      index === 0 ? context.moveTo(x, y + dy) : context.lineTo(x, y + dy),
    );
    context.strokeStyle = rgba(color, dy ? 0.18 : 0.75);
    context.lineWidth = width;
    context.stroke();
  }
}

function paintFlagstones(
  context: CanvasRenderingContext2D,
  tile: SceneTerrainTile,
  seed: number,
): void {
  const style = getTileStyle(tile);
  const half = TILE_PX / 2;
  const jitter = (salt: number) => (hashCell(seed, salt, 5) - 0.5) * 10;

  strokeJoint(
    context,
    [
      [0, half + jitter(1)],
      [half, half + jitter(2)],
      [TILE_PX, half + jitter(1)],
    ],
    parseHex(style.shade),
    parseHex(style.light),
    3,
  );
  strokeJoint(
    context,
    [
      [half + jitter(3), 0],
      [half + jitter(4), half],
    ],
    parseHex(style.shade),
    parseHex(style.light),
    3,
  );
  strokeJoint(
    context,
    [
      [TILE_PX * 0.25 + jitter(6), half],
      [TILE_PX * 0.25 + jitter(7), TILE_PX],
    ],
    parseHex(style.shade),
    parseHex(style.light),
    3,
  );
}

function paintCracks(
  context: CanvasRenderingContext2D,
  color: string,
  seed: number,
  count: number,
  alpha: number,
): void {
  context.strokeStyle = color;
  context.globalAlpha = alpha;
  context.lineCap = 'round';

  for (let crack = 0; crack < count; crack += 1) {
    let x = hashCell(crack, seed, 31) * TILE_PX;
    let y = hashCell(crack, seed, 32) * TILE_PX;
    let angle = hashCell(crack, seed, 33) * Math.PI * 2;

    context.beginPath();
    context.moveTo(x, y);

    for (let step = 0; step < 6; step += 1) {
      angle += (hashCell(crack, step, seed) - 0.5) * 1.4;
      x += Math.cos(angle) * 9;
      y += Math.sin(angle) * 9;
      context.lineTo(x, y);
    }

    context.lineWidth = 1.4;
    context.stroke();
  }

  context.globalAlpha = 1;
}

function paintPlanks(context: CanvasRenderingContext2D, seed: number): void {
  const style = getTileStyle('wood');
  const plank = TILE_PX / 4;

  for (let row = 0; row < 4; row += 1) {
    const tone = hashCell(row, seed, 9);

    context.fillStyle = rgba(
      parseHex(tone > 0.5 ? style.light : style.shade),
      0.22,
    );
    context.fillRect(0, row * plank, TILE_PX, plank);

    // Grain.
    context.strokeStyle = rgba(parseHex(style.shade), 0.35);
    context.lineWidth = 1;

    for (let grain = 0; grain < 4; grain += 1) {
      const gy = row * plank + 4 + grain * 7 + hashCell(row, grain, seed) * 3;

      context.beginPath();
      context.moveTo(0, gy);
      context.bezierCurveTo(
        TILE_PX * 0.3,
        gy + 2,
        TILE_PX * 0.6,
        gy - 2,
        TILE_PX,
        gy,
      );
      context.stroke();
    }

    strokeJoint(
      context,
      [
        [0, row * plank],
        [TILE_PX, row * plank],
      ],
      parseHex('#1a1008'),
      parseHex(style.light),
      2,
    );

    const joint = ((row * 0.37 + hashCell(row, seed, 4)) % 1) * TILE_PX;

    strokeJoint(
      context,
      [
        [joint, row * plank],
        [joint, (row + 1) * plank],
      ],
      parseHex('#1a1008'),
      parseHex(style.light),
      2,
    );
  }
}

function paintGrass(context: CanvasRenderingContext2D, seed: number): void {
  const style = getTileStyle('grass');

  scatter(context, seed, 260, (x, y, r, index) => {
    const color = r > 0.6 ? style.speckle : r > 0.3 ? style.light : style.shade;
    const lean = (hashCell(index, seed, 7) - 0.5) * 5;

    context.strokeStyle = rgba(parseHex(color), 0.55);
    context.lineWidth = 1.2;
    context.beginPath();
    context.moveTo(x, y);
    context.lineTo(x + lean, y - 4 - r * 5);
    context.stroke();
  });
}

function paintPebbles(
  context: CanvasRenderingContext2D,
  tile: SceneTerrainTile,
  seed: number,
  count: number,
  size: number,
): void {
  const style = getTileStyle(tile);

  scatter(context, seed, count, (x, y, r) => {
    const radius = 1.5 + r * size;

    context.fillStyle = rgba(parseHex('#000000'), 0.35);
    context.beginPath();
    context.ellipse(x + 1, y + 1.5, radius, radius * 0.75, 0, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = rgba(
      parseHex(r > 0.5 ? style.light : style.speckle),
      0.9,
    );
    context.beginPath();
    context.ellipse(x, y, radius, radius * 0.75, r * 3, 0, Math.PI * 2);
    context.fill();
  });
}

function paintBricks(context: CanvasRenderingContext2D, seed: number): void {
  const style = getTileStyle('wall_brick');
  const rows = 4;
  const rowHeight = TILE_PX / rows;

  for (let row = 0; row < rows; row += 1) {
    const offset = row % 2 === 0 ? 0 : TILE_PX / 4;

    for (let col = -1; col < 3; col += 1) {
      const x = offset + col * (TILE_PX / 2);
      const tone = hashCell(row * 7 + col, seed, 13);

      context.fillStyle = rgba(
        mix(parseHex(style.base), parseHex(style.light), tone * 0.6),
        0.55,
      );
      context.fillRect(
        x + 2,
        row * rowHeight + 2,
        TILE_PX / 2 - 4,
        rowHeight - 4,
      );
      context.fillStyle = rgba(parseHex(style.light), 0.25);
      context.fillRect(x + 2, row * rowHeight + 2, TILE_PX / 2 - 4, 2);
    }
  }
}

/** One static variant of a tile, `TILE_PX` square. */
export function paintTileVariant(
  context: CanvasRenderingContext2D,
  tile: SceneTerrainTile,
  variant: number,
): void {
  const seed = PAINTED_TILES.indexOf(tile) * 17 + variant * 3 + 1;
  const style = getTileStyle(tile);

  const contrast: Partial<Record<SceneTerrainTile, number>> = {
    chasm: 0.6,
    dirt: 1.1,
    grass: 0.9,
    ice: 0.7,
    sand: 0.7,
    void: 0.4,
  };

  paintNoiseField(context, tile, seed, contrast[tile] ?? 0.9);

  switch (tile) {
    case 'flagstone':
      paintFlagstones(context, tile, seed);
      paintCracks(context, style.shade, seed, 2, 0.6);
      break;
    case 'stone':
    case 'wall':
      paintCracks(context, style.shade, seed, 3, 0.55);
      paintPebbles(context, tile, seed, 6, 2);
      break;
    case 'wood':
      paintPlanks(context, seed);
      break;
    case 'grass':
      paintGrass(context, seed);
      break;
    case 'dirt':
    case 'sand':
      paintPebbles(context, tile, seed, tile === 'sand' ? 30 : 14, 1.4);
      break;
    case 'rubble':
      paintPebbles(context, tile, seed, 22, 5);
      break;
    case 'ice':
      paintCracks(context, style.speckle, seed, 4, 0.7);
      break;
    case 'chasm':
    case 'void': {
      const depth = context.createRadialGradient(
        TILE_PX / 2,
        TILE_PX / 2,
        4,
        TILE_PX / 2,
        TILE_PX / 2,
        TILE_PX * 0.75,
      );

      depth.addColorStop(0, 'rgba(0, 0, 0, 0.6)');
      depth.addColorStop(1, 'rgba(0, 0, 0, 0)');
      context.fillStyle = depth;
      context.fillRect(0, 0, TILE_PX, TILE_PX);
      break;
    }
    case 'wall_brick':
      paintBricks(context, seed);
      break;
    default:
      break;
  }
}

/** The lifted top face of a raised tile: the tile art plus a bevel. */
export function paintRaisedFace(
  context: CanvasRenderingContext2D,
  tile: SceneTerrainTile,
  variant: number,
): void {
  paintTileVariant(context, tile, variant);
  paintRaisedBevel(context, TILE_PX);
}

/**
 * The light-from-above bevel that makes a top face read as raised. Applied
 * over procedural and painted tops alike, at whatever size they are drawn.
 */
export function paintRaisedBevel(
  context: CanvasRenderingContext2D,
  size: number,
): void {
  const bevel = context.createLinearGradient(0, 0, 0, size);

  bevel.addColorStop(0, 'rgba(255, 240, 210, 0.16)');
  bevel.addColorStop(0.5, 'rgba(255, 240, 210, 0)');
  bevel.addColorStop(1, 'rgba(0, 0, 0, 0.18)');
  context.fillStyle = bevel;
  context.fillRect(0, 0, size, size);
  context.strokeStyle = 'rgba(255, 230, 190, 0.2)';
  context.lineWidth = Math.max(2, size / 64);
  context.strokeRect(1, 1, size - 2, size - 2);
}

/**
 * One frame of an animated liquid surface, drawn over the static tile.
 *
 * The highlight pattern is tileable in space and loops in time, so adjacent
 * cells form one continuous surface and the animation has no seam.
 */
export function paintLiquidFrame(
  context: CanvasRenderingContext2D,
  tile: SceneTerrainTile,
  frame: number,
): void {
  const style = getTileStyle(tile);
  const isLava = tile === 'lava';
  const light = parseHex(isLava ? '#ffcf5a' : style.speckle);
  const image = context.createImageData(TILE_PX, TILE_PX);
  const phase = (frame / LIQUID_FRAMES) * Math.PI * 2;
  const seed = PAINTED_TILES.indexOf(tile) * 31 + 7;

  for (let py = 0; py < TILE_PX; py += 1) {
    for (let px = 0; px < TILE_PX; px += 1) {
      // Two noise fields drifting in opposite directions; their difference
      // forms the thin bright ridges that read as caustics or molten veins.
      const shiftX = Math.cos(phase) * 6;
      const shiftY = Math.sin(phase) * 6;
      const a = fbm(px + shiftX, py + shiftY, seed, 3);
      const b = fbm(px - shiftY, py + shiftX, seed + 50, 3);
      const ridge = 1 - Math.min(1, Math.abs(a - b) * (isLava ? 6 : 9));
      const intensity = ridge ** (isLava ? 2.2 : 3.5);
      const offset = (py * TILE_PX + px) * 4;

      image.data[offset] = light[0];
      image.data[offset + 1] = light[1];
      image.data[offset + 2] = light[2];
      image.data[offset + 3] = Math.round(intensity * (isLava ? 230 : 120));
    }
  }

  context.putImageData(image, 0, 0);
}

/** Soft radial light, white at the centre; tinted per use in the renderer. */
export function paintRadialLight(
  context: CanvasRenderingContext2D,
  size: number,
): void {
  const gradient = context.createRadialGradient(
    size / 2,
    size / 2,
    0,
    size / 2,
    size / 2,
    size / 2,
  );

  gradient.addColorStop(0, 'rgba(255, 255, 255, 1)');
  gradient.addColorStop(0.35, 'rgba(255, 255, 255, 0.45)');
  gradient.addColorStop(1, 'rgba(255, 255, 255, 0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, size, size);
}
