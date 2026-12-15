/**
 * The contract between painted map art and the renderer.
 *
 * Art lives under `public/assets/map/` and is listed in `manifest.json`,
 * which `scripts/art-manifest.mjs` writes from the files actually present.
 * Every entry is optional: whatever is missing keeps its procedural stand-in,
 * so art can arrive one file at a time without the map ever breaking.
 *
 * File names are the naming contract artists deliver against:
 *
 *   tiles/<terrain>_<n>.png        floor variants, seamless, square
 *   tiles/<terrain>_top_<n>.png    top face of a raised tile (wall, wall_brick)
 *   props/<part>.png               one entity part, transparent, square
 *   tokens/frame_<kind>.png        token rim for player / ally / monster / npc
 */
import type { SceneTerrainTile } from '@dnd/protocol';

import { tacticalTileStyles } from '../tactical-map-render';
import type { MapTokenKind } from '../tactical-map-render';
import type { DecorPart } from './decor-painter';

export const ART_ROOT = '/assets/map';

export const DECOR_PARTS: readonly DecorPart[] = [
  'door_frame',
  'door_leaf',
  'gate_frame',
  'gate_bars',
  'stairs',
  'portal_ring',
  'archway',
  'crate',
  'barrel',
  'chest',
  'bush',
  'boulder',
  'spawn_rune',
];

export const TOKEN_FRAME_KINDS: readonly MapTokenKind[] = [
  'player',
  'ally',
  'monster',
  'npc',
];

const TERRAIN_TILES = new Set(Object.keys(tacticalTileStyles));

export type MapArtManifest = {
  tiles: Partial<Record<SceneTerrainTile, string[]>>;
  tileTops: Partial<Record<SceneTerrainTile, string[]>>;
  props: Partial<Record<DecorPart, string>>;
  tokenFrames: Partial<Record<MapTokenKind, string>>;
};

export const EMPTY_MAP_ART_MANIFEST: MapArtManifest = {
  props: {},
  tileTops: {},
  tiles: {},
  tokenFrames: {},
};

/** A relative path inside the art root - never a URL, never `..`. */
function isSafeArtPath(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[a-z0-9_/-]+\.(png|webp)$/.test(value) &&
    !value.includes('..') &&
    !value.startsWith('/')
  );
}

function readRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function readPathList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter(isSafeArtPath) : [];
}

/**
 * Reads a manifest defensively: unknown keys, unsafe paths and wrong shapes
 * are dropped rather than thrown on, because a bad manifest must degrade to
 * procedural art, not to a broken map.
 */
export function parseMapArtManifest(raw: unknown): MapArtManifest {
  const root = readRecord(raw);
  const manifest: MapArtManifest = {
    props: {},
    tileTops: {},
    tiles: {},
    tokenFrames: {},
  };

  for (const [key, value] of Object.entries(readRecord(root.tiles))) {
    const paths = readPathList(value);

    if (TERRAIN_TILES.has(key) && paths.length > 0) {
      manifest.tiles[key as SceneTerrainTile] = paths;
    }
  }

  for (const [key, value] of Object.entries(readRecord(root.tileTops))) {
    const paths = readPathList(value);

    if (TERRAIN_TILES.has(key) && paths.length > 0) {
      manifest.tileTops[key as SceneTerrainTile] = paths;
    }
  }

  for (const [key, value] of Object.entries(readRecord(root.props))) {
    if (DECOR_PARTS.includes(key as DecorPart) && isSafeArtPath(value)) {
      manifest.props[key as DecorPart] = value;
    }
  }

  for (const [key, value] of Object.entries(readRecord(root.tokenFrames))) {
    if (
      TOKEN_FRAME_KINDS.includes(key as MapTokenKind) &&
      isSafeArtPath(value)
    ) {
      manifest.tokenFrames[key as MapTokenKind] = value;
    }
  }

  return manifest;
}

/** Every file the manifest names, for loading in one batch. */
export function listMapArtPaths(manifest: MapArtManifest): string[] {
  return [
    ...new Set([
      ...Object.values(manifest.tiles).flat(),
      ...Object.values(manifest.tileTops).flat(),
      ...Object.values(manifest.props),
      ...Object.values(manifest.tokenFrames),
    ]),
  ].filter((path): path is string => typeof path === 'string');
}
