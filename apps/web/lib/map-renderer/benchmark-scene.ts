/**
 * A deterministic, busy map for the ROADMAP M4 renderer benchmark: rooms and
 * corridors walled in brick and stone, a river, lava pools, grass, rubble,
 * props, and tokens that walk and take damage. Nothing here touches the
 * server; it exists so two renderers can be compared on identical input.
 */
import type { SceneTerrainTile } from '@dnd/protocol';

import { getTileStyle, hashCell } from '../tactical-map-render';
import type { MapDecor, MapToken, MapTokenKind } from '../tactical-map-render';
import type { MapRenderTerrain } from './frame';

export type BenchmarkSceneOptions = {
  width: number;
  height: number;
  tokenCount: number;
  /** Replace everything farther than this many cells from the map centre with fog. */
  fogRadius?: number;
};

export type BenchmarkScene = {
  grid: { cellSizeFeet: number; width: number; height: number };
  terrain: MapRenderTerrain;
  decor: MapDecor[];
  tokens: MapToken[];
};

const ROOM = 12;
const KINDS: MapTokenKind[] = ['player', 'ally', 'monster', 'npc'];
/** A spread of condition sets, so condition effects are part of the load. */
const BENCHMARK_CONDITIONS: ReadonlyArray<readonly string[]> = [
  [],
  ['poisoned'],
  [],
  ['prone', 'frightened'],
  [],
  ['invisible'],
  ['stunned', 'restrained', 'blinded'],
];

function tileFor(
  x: number,
  y: number,
  width: number,
  height: number,
): SceneTerrainTile {
  if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
    return 'wall';
  }

  const onWallX = x % ROOM === 0;
  const onWallY = y % ROOM === 0;
  const doorX = y % ROOM === ROOM / 2 || y % ROOM === ROOM / 2 + 1;
  const doorY = x % ROOM === ROOM / 2 || x % ROOM === ROOM / 2 + 1;

  if ((onWallX && !doorX) || (onWallY && !doorY)) {
    return (Math.floor(x / ROOM) + Math.floor(y / ROOM)) % 2 === 0
      ? 'wall_brick'
      : 'wall';
  }

  // A river crossing the map diagonally.
  const river = Math.abs(y - (x * 0.6 + height * 0.2 + Math.sin(x * 0.2) * 3));

  if (river < 1.2) {
    return 'deep_water';
  }

  if (river < 2.4) {
    return 'water';
  }

  const room = Math.floor(x / ROOM) * 31 + Math.floor(y / ROOM) * 17;
  const roll = hashCell(Math.floor(x / ROOM), Math.floor(y / ROOM), 77);

  if (roll > 0.85 && hashCell(x, y, room) > 0.55) {
    return 'lava';
  }

  if (roll > 0.7) {
    return hashCell(x, y, 5) > 0.8 ? 'rubble' : 'dirt';
  }

  if (roll > 0.55) {
    return hashCell(x, y, 6) > 0.9 ? 'sand' : 'grass';
  }

  if (roll > 0.35) {
    return 'wood';
  }

  return roll > 0.15 ? 'flagstone' : 'stone';
}

function isWalkable(tile: SceneTerrainTile | null | undefined): boolean {
  return (
    tile !== null &&
    tile !== undefined &&
    !getTileStyle(tile).raised &&
    tile !== 'deep_water' &&
    tile !== 'lava' &&
    tile !== 'chasm'
  );
}

export function buildBenchmarkScene(
  options: BenchmarkSceneOptions,
): BenchmarkScene {
  const { width, height } = options;
  const tiles: (SceneTerrainTile | null)[] = [];
  const illumination: MapRenderTerrain['illumination'] = [];
  const cx = width / 2;
  const cy = height / 2;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const distance = Math.hypot(x - cx, y - cy);
      const fogged =
        options.fogRadius !== undefined && distance > options.fogRadius;

      tiles.push(fogged ? null : tileFor(x, y, width, height));
      illumination.push(
        fogged
          ? 'dark'
          : options.fogRadius !== undefined &&
              distance > options.fogRadius * 0.7
            ? 'dim'
            : 'bright',
      );
    }
  }

  const walkable = (x: number, y: number) =>
    x >= 0 &&
    y >= 0 &&
    x < width &&
    y < height &&
    isWalkable(tiles[y * width + x]);

  const decor: MapDecor[] = [];

  for (let index = 0; decor.length < 40 && index < 4000; index += 1) {
    const x = Math.floor(hashCell(index, 3, 91) * width);
    const y = Math.floor(hashCell(index, 4, 91) * height);

    if (walkable(x, y)) {
      const kind = (['object', 'terrain', 'spawn', 'transition'] as const)[
        index % 4
      ]!;

      decor.push({
        // Every other door is shut, so both door states are on the map.
        blocksVision: kind === 'transition' && index % 8 === 3,
        footprint: { height: 1, width: 1 },
        hidden: index % 9 === 0,
        id: `decor-${index}`,
        kind,
        // A torch on every fifth prop exercises the light layer.
        light:
          kind === 'object' && index % 5 === 0
            ? { brightRadius: 2, dimRadius: 4 }
            : null,
        name: `Prop ${index}`,
        position: { x, y },
        transitionKind:
          kind === 'transition'
            ? (['door', 'stairs', 'portal', 'gate', 'other'] as const)[
                Math.floor(index / 4) % 5
              ]!
            : null,
      });
    }
  }

  const tokens: MapToken[] = [];
  const taken = new Set(
    decor.map((item) => `${item.position.x},${item.position.y}`),
  );

  for (
    let index = 0;
    tokens.length < options.tokenCount && index < 20000;
    index += 1
  ) {
    const x = Math.floor(hashCell(index, 1, 53) * width);
    const y = Math.floor(hashCell(index, 2, 53) * height);
    const key = `${x},${y}`;

    if (!walkable(x, y) || taken.has(key)) {
      continue;
    }

    taken.add(key);

    const n = tokens.length;
    const max = 20 + (n % 5) * 10;

    tokens.push({
      conditions: BENCHMARK_CONDITIONS[n % BENCHMARK_CONDITIONS.length]!,
      defeated: false,
      entityId: null,
      footprint: { height: 1, width: 1 },
      hp: { current: max, max },
      id: `token-${n}`,
      initials: `T${n}`,
      isCurrentTurn: n === 0,
      isSelected: false,
      isTarget: n === 1,
      kind: KINDS[n % KINDS.length]!,
      name: `Token ${n}`,
      participantId: null,
      position: { x, y },
    });
  }

  return {
    decor,
    grid: { cellSizeFeet: 5, height, width },
    terrain: { illumination, tiles },
    tokens,
  };
}

/**
 * Tokens after `step` rounds of a deterministic random walk: each round every
 * token tries one orthogonal step onto free, walkable ground, and every fourth
 * round a few take damage. Returns new objects; the input is not mutated.
 */
export function stepBenchmarkTokens(
  scene: BenchmarkScene,
  tokens: MapToken[],
  step: number,
): MapToken[] {
  const { width, height } = scene.grid;
  const occupied = new Set(
    tokens.map((token) => `${token.position.x},${token.position.y}`),
  );
  const directions = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const;

  return tokens.map((token, index) => {
    const [dx, dy] = directions[Math.floor(hashCell(index, step, 61) * 4)]!;
    const x = token.position.x + dx;
    const y = token.position.y + dy;
    const key = `${x},${y}`;
    const free =
      x >= 0 &&
      y >= 0 &&
      x < width &&
      y < height &&
      isWalkable(scene.terrain.tiles[y * width + x]) &&
      !occupied.has(key);
    let position = token.position;

    if (free) {
      occupied.delete(`${token.position.x},${token.position.y}`);
      occupied.add(key);
      position = { x, y };
    }

    const hurt = step % 4 === 0 && hashCell(index, step, 71) > 0.8;
    const current = token.hp
      ? hurt
        ? Math.max(1, token.hp.current - 3)
        : token.hp.current
      : 0;

    return {
      ...token,
      hp: token.hp ? { current, max: token.hp.max } : null,
      isCurrentTurn: index === step % tokens.length,
      position,
    };
  });
}

/** Frame-time summary for one benchmark phase. */
export function summarizeFrameTimes(frameMs: number[]): {
  frames: number;
  avgFps: number;
  p50Ms: number;
  p95Ms: number;
  maxMs: number;
  /** Share of frames slower than 1/50 s - visible stutter at a 60 Hz target. */
  slowFrameShare: number;
} {
  if (frameMs.length === 0) {
    return {
      avgFps: 0,
      frames: 0,
      maxMs: 0,
      p50Ms: 0,
      p95Ms: 0,
      slowFrameShare: 0,
    };
  }

  const sorted = [...frameMs].sort((a, b) => a - b);
  const total = frameMs.reduce((sum, value) => sum + value, 0);
  const at = (q: number) =>
    sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!;
  const round = (value: number) => Math.round(value * 100) / 100;

  return {
    avgFps: round(1000 / (total / frameMs.length)),
    frames: frameMs.length,
    maxMs: round(sorted.at(-1)!),
    p50Ms: round(at(0.5)),
    p95Ms: round(at(0.95)),
    slowFrameShare: round(
      frameMs.filter((value) => value > 20).length / frameMs.length,
    ),
  };
}
