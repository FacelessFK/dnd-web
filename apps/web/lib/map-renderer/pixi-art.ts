/**
 * Loads painted map art listed in `public/assets/map/manifest.json` into GPU
 * textures. Never throws: no manifest, a bad manifest, or a file that fails to
 * decode all leave that slot empty, and the renderer keeps drawing its
 * procedural stand-in there.
 */
import { ImageSource, Texture } from 'pixi.js';
import type { SceneTerrainTile } from '@dnd/protocol';

import type { MapTokenKind } from '../tactical-map-render';
import {
  ART_ROOT,
  EMPTY_MAP_ART_MANIFEST,
  listMapArtPaths,
  parseMapArtManifest,
  type MapArtManifest,
} from './art-manifest';
import type { DecorPart } from './decor-painter';

export type MapArt = {
  /** How many files loaded; 0 means fully procedural. */
  readonly loadedCount: number;
  tile(tile: SceneTerrainTile, variant: number): Texture | null;
  tileTop(tile: SceneTerrainTile, variant: number): Texture | null;
  prop(part: DecorPart): Texture | null;
  tokenFrame(kind: MapTokenKind): Texture | null;
  destroy(): void;
};

async function fetchManifest(): Promise<MapArtManifest> {
  try {
    const response = await fetch(`${ART_ROOT}/manifest.json`, {
      cache: 'no-cache',
    });

    return response.ok
      ? parseMapArtManifest(await response.json())
      : EMPTY_MAP_ART_MANIFEST;
  } catch {
    return EMPTY_MAP_ART_MANIFEST;
  }
}

async function loadTexture(path: string): Promise<Texture | null> {
  try {
    const response = await fetch(`${ART_ROOT}/${path}`);

    if (!response.ok) {
      return null;
    }

    const bitmap = await createImageBitmap(await response.blob());
    // Art is painted larger than it is usually shown; mipmaps keep it from
    // shimmering when the camera zooms out.
    const source = new ImageSource({
      autoGenerateMipmaps: true,
      resource: bitmap,
      scaleMode: 'linear',
    });

    return new Texture({ source });
  } catch {
    return null;
  }
}

export async function loadMapArt(): Promise<MapArt> {
  const manifest = await fetchManifest();
  const paths = listMapArtPaths(manifest);
  const loaded = new Map<string, Texture>();

  await Promise.all(
    paths.map(async (path) => {
      const texture = await loadTexture(path);

      if (texture) {
        loaded.set(path, texture);
      }
    }),
  );

  const pick = (list: string[] | undefined, variant: number) => {
    const present = (list ?? []).filter((path) => loaded.has(path));

    return present.length > 0
      ? loaded.get(present[Math.abs(variant) % present.length]!)!
      : null;
  };
  const one = (path: string | undefined) =>
    path ? (loaded.get(path) ?? null) : null;

  return {
    loadedCount: loaded.size,
    prop: (part) => one(manifest.props[part]),
    tile: (tile, variant) => pick(manifest.tiles[tile], variant),
    tileTop: (tile, variant) => pick(manifest.tileTops[tile], variant),
    tokenFrame: (kind) => one(manifest.tokenFrames[kind]),
    destroy() {
      for (const texture of loaded.values()) {
        texture.destroy(true);
      }

      loaded.clear();
    },
  };
}
