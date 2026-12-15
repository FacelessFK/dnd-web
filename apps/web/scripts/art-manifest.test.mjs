import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildManifest,
  checkArtFile,
  classifyArtFile,
  readPngSize,
} from './art-manifest.mjs';

test('file names map onto manifest slots by the naming contract', () => {
  assert.deepEqual(classifyArtFile('tiles/stone_0.png'), {
    index: 0,
    key: 'stone',
    section: 'tiles',
  });
  assert.deepEqual(classifyArtFile('tiles/deep_water_3.png'), {
    index: 3,
    key: 'deep_water',
    section: 'tiles',
  });
  assert.deepEqual(classifyArtFile('tiles/wall_brick_top_1.png'), {
    index: 1,
    key: 'wall_brick',
    section: 'tileTops',
  });
  assert.deepEqual(classifyArtFile('props/door_leaf.png'), {
    index: 0,
    key: 'door_leaf',
    section: 'props',
  });
  assert.deepEqual(classifyArtFile('tokens/frame_monster.png'), {
    index: 0,
    key: 'monster',
    section: 'tokenFrames',
  });
  assert.equal(classifyArtFile('tiles/Stone 0.png'), null);
  assert.equal(classifyArtFile('readme.txt'), null);
});

function pngHeader(width, height) {
  const buffer = Buffer.alloc(24);

  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buffer, 0);
  buffer.write('IHDR', 12, 'ascii');
  buffer.writeUInt32BE(width, 16);
  buffer.writeUInt32BE(height, 20);

  return buffer;
}

test('PNG dimensions come from the header; non-PNGs are recognised', () => {
  assert.deepEqual(readPngSize(pngHeader(512, 512)), {
    height: 512,
    width: 512,
  });
  assert.equal(readPngSize(Buffer.from('not a png at all, really')), null);
});

test('files are checked for shape, size and validity', () => {
  assert.deepEqual(
    checkArtFile({
      bytes: 1000,
      path: 'tiles/stone_0.png',
      size: { height: 512, width: 512 },
    }),
    [],
  );
  assert.equal(
    checkArtFile({
      bytes: 1000,
      path: 'tiles/stone_0.png',
      size: { height: 256, width: 512 },
    }).length,
    1,
  );
  assert.equal(
    checkArtFile({
      bytes: 1000,
      path: 'props/crate.png',
      size: { height: 64, width: 64 },
    }).length,
    1,
  );
  assert.equal(
    checkArtFile({
      bytes: 3 * 1024 * 1024,
      path: 'props/crate.png',
      size: { height: 512, width: 512 },
    }).length,
    1,
  );
  assert.equal(
    checkArtFile({ bytes: 10, path: 'props/crate.png', size: null }).length,
    1,
  );
});

test('the manifest orders tile variants by their index', () => {
  const manifest = buildManifest([
    {
      path: 'tiles/stone_2.png',
      slot: { index: 2, key: 'stone', section: 'tiles' },
    },
    {
      path: 'tiles/stone_0.png',
      slot: { index: 0, key: 'stone', section: 'tiles' },
    },
    {
      path: 'props/crate.png',
      slot: { index: 0, key: 'crate', section: 'props' },
    },
  ]);

  assert.deepEqual(manifest.tiles.stone, [
    'tiles/stone_0.png',
    'tiles/stone_2.png',
  ]);
  assert.equal(manifest.props.crate, 'props/crate.png');
});
