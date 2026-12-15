import assert from 'node:assert/strict';
import test from 'node:test';

import { getTileStyle } from '../tactical-map-render';
import {
  buildBenchmarkScene,
  stepBenchmarkTokens,
  summarizeFrameTimes,
} from './benchmark-scene';

const options = { height: 100, tokenCount: 50, width: 100 };

test('the benchmark map is the size and density M4 asks for', () => {
  const scene = buildBenchmarkScene(options);

  assert.equal(scene.terrain.tiles.length, 100 * 100);
  assert.equal(scene.terrain.illumination.length, 100 * 100);
  assert.equal(scene.tokens.length, 50);
  assert.ok(scene.decor.length >= 20);

  const kinds = new Set(scene.terrain.tiles);

  for (const tile of ['wall', 'wall_brick', 'water', 'deep_water', 'lava']) {
    assert.ok(kinds.has(tile as never), `expected ${tile} on the map`);
  }
});

test('the benchmark map is deterministic', () => {
  assert.deepEqual(buildBenchmarkScene(options), buildBenchmarkScene(options));
});

test('a fog radius removes distant cells instead of shading them', () => {
  const scene = buildBenchmarkScene({ ...options, fogRadius: 20 });

  assert.equal(scene.terrain.tiles[0], null);
  assert.equal(scene.terrain.illumination[0], 'dark');
  assert.notEqual(scene.terrain.tiles[50 * 100 + 50], null);
});

test('tokens walk only onto free walkable ground and never share a cell', () => {
  const scene = buildBenchmarkScene(options);
  let tokens = scene.tokens;

  for (let step = 1; step <= 40; step += 1) {
    tokens = stepBenchmarkTokens(scene, tokens, step);

    const cells = tokens.map(
      (token) => `${token.position.x},${token.position.y}`,
    );

    assert.equal(new Set(cells).size, tokens.length, `overlap at step ${step}`);

    for (const token of tokens) {
      const tile =
        scene.terrain.tiles[token.position.y * 100 + token.position.x];

      assert.ok(tile && !getTileStyle(tile).raised, `token on ${tile}`);
    }
  }

  assert.notDeepEqual(
    tokens.map((token) => token.position),
    scene.tokens.map((token) => token.position),
  );
});

test('frame-time summaries report fps, percentiles and stutter', () => {
  const summary = summarizeFrameTimes([16, 16, 16, 16, 40]);

  assert.equal(summary.frames, 5);
  assert.equal(summary.avgFps, 48.08);
  assert.equal(summary.p50Ms, 16);
  assert.equal(summary.maxMs, 40);
  assert.equal(summary.slowFrameShare, 0.2);
  assert.equal(summarizeFrameTimes([]).frames, 0);
});
