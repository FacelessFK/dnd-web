import assert from 'node:assert/strict';
import test from 'node:test';

import {
  EMPTY_MAP_ART_MANIFEST,
  listMapArtPaths,
  parseMapArtManifest,
} from './art-manifest';

test('a well-formed manifest is read as given', () => {
  const manifest = parseMapArtManifest({
    props: { door_leaf: 'props/door_leaf.png' },
    tileTops: { wall: ['tiles/wall_top_0.png'] },
    tiles: { stone: ['tiles/stone_0.png', 'tiles/stone_1.png'] },
    tokenFrames: { monster: 'tokens/frame_monster.png' },
  });

  assert.deepEqual(manifest.tiles.stone, [
    'tiles/stone_0.png',
    'tiles/stone_1.png',
  ]);
  assert.deepEqual(manifest.tileTops.wall, ['tiles/wall_top_0.png']);
  assert.equal(manifest.props.door_leaf, 'props/door_leaf.png');
  assert.equal(manifest.tokenFrames.monster, 'tokens/frame_monster.png');
});

test('garbage degrades to an empty manifest instead of throwing', () => {
  for (const raw of [null, undefined, 42, 'x', [], { tiles: 'nope' }]) {
    assert.deepEqual(parseMapArtManifest(raw), EMPTY_MAP_ART_MANIFEST);
  }
});

test('unknown keys and unsafe paths are dropped', () => {
  const manifest = parseMapArtManifest({
    props: {
      door_leaf: '../../secrets.png',
      not_a_part: 'props/x.png',
      portal_ring: 'https://evil.example/ring.png',
      stairs: '/absolute/stairs.png',
    },
    tiles: {
      marble: ['tiles/marble_0.png'],
      stone: ['tiles/stone_0.png', 'tiles/STONE.PNG', 7],
    },
    tokenFrames: { dragon: 'tokens/frame_dragon.png' },
  });

  assert.deepEqual(manifest.props, {});
  assert.deepEqual(manifest.tiles, { stone: ['tiles/stone_0.png'] });
  assert.deepEqual(manifest.tokenFrames, {});
});

test('every named file is listed once for loading', () => {
  const paths = listMapArtPaths(
    parseMapArtManifest({
      props: { crate: 'props/crate.png' },
      tileTops: { wall: ['tiles/wall_top_0.png'] },
      tiles: { stone: ['tiles/stone_0.png'], wall: ['tiles/stone_0.png'] },
      tokenFrames: { npc: 'tokens/frame_npc.png' },
    }),
  );

  assert.deepEqual(paths.sort(), [
    'props/crate.png',
    'tiles/stone_0.png',
    'tiles/wall_top_0.png',
    'tokens/frame_npc.png',
  ]);
});
