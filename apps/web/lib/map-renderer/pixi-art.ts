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
  /**
   * Tile art as decoded images, not textures: the texture builder paints them
   * into its atlases so painted terrain still draws in one batch.
   */
  tileImage(tile: SceneTerrainTile, variant: number): ImageBitmap | null;
  tileTopImage(tile: SceneTerrainTile, variant: number): ImageBitmap | null;
  hasTileArt(): boolean;
  /** Frees decoded tile images once they have been painted into atlases. */
  releaseTileImages(): void;
  prop(part: DecorPart): Texture | null;
  tokenFrame(kind: MapTokenKind): Texture | null;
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

async function loadBitmap(path: string): Promise<ImageBitmap | null> {
  try {
    const response = await fetch(`${ART_ROOT}/${path}`);

    return response.ok ? await createImageBitmap(await response.blob()) : null;
  } catch {
    return null;
  }
}

function toTexture(bitmap: ImageBitmap): Texture {
  // Art is painted larger than it is usually shown; mipmaps keep it from
  // shimmering when the camera zooms out.
  return new Texture({
    source: new ImageSource({
      autoGenerateMipmaps: true,
      resource: bitmap,
      scaleMode: 'linear',
    }),
  });
}

/**
 * The art for this page, loaded once and shared by every renderer: the map
 * remounts as the HUD changes shape, and each mount re-fetching and
 * re-decoding the whole pack was wasted work and memory.
 */
let sharedArt: Promise<MapArt> | null = null;

export function loadMapArt(): Promise<MapArt> {
  sharedArt ??= loadMapArtOnce();

  return sharedArt;
}

async function loadMapArtOnce(): Promise<MapArt> {
  const manifest = await fetchManifest();
  const bitmaps = new Map<string, ImageBitmap>();

  await Promise.all(
    listMapArtPaths(manifest).map(async (path) => {
      const bitmap = await loadBitmap(path);

      if (bitmap) {
        bitmaps.set(path, bitmap);
      }
    }),
  );

  // Props and token rims are few, so each is its own texture; created on
  // first use and owned here.
  const textures = new Map<string, Texture>();
  const texture = (path: string | undefined) => {
    const bitmap = path ? bitmaps.get(path) : undefined;

    if (!path || !bitmap) {
      return null;
    }

    let made = textures.get(path);

    if (!made) {
      made = toTexture(bitmap);
      textures.set(path, made);
    }

    return made;
  };
  const pick = (list: string[] | undefined, variant: number) => {
    const present = (list ?? []).filter((path) => bitmaps.has(path));

    return present.length > 0
      ? bitmaps.get(present[Math.abs(variant) % present.length]!)!
      : null;
  };
  const tilePaths = [
    ...Object.values(manifest.tiles).flat(),
    ...Object.values(manifest.tileTops).flat(),
  ];

  const tileArt = tilePaths.some((path) => bitmaps.has(path));

  return {
    hasTileArt: () => tileArt,
    loadedCount: bitmaps.size,
    prop: (part) => texture(manifest.props[part]),
    tileImage: (tile, variant) => pick(manifest.tiles[tile], variant),
    tileTopImage: (tile, variant) => pick(manifest.tileTops[tile], variant),
    tokenFrame: (kind) => texture(manifest.tokenFrames[kind]),
    releaseTileImages() {
      for (const path of tilePaths) {
        bitmaps.get(path)?.close();
        bitmaps.delete(path);
      }
    },
  };
}
