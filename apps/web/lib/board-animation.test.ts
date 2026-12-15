import assert from 'node:assert/strict';
import test from 'node:test';

import {
  diffTokens,
  getHitShake,
  getMoveDurationSeconds,
  getStepHop,
  interpolatePosition,
  type TokenSnapshot,
} from './board-animation';

function token(
  id: string,
  x: number,
  y: number,
  hp: number | null = 10,
  defeated = false,
): TokenSnapshot {
  return {
    defeated,
    footprint: { height: 1, width: 1 },
    hp: hp === null ? null : { current: hp, max: 10 },
    id,
    position: { x, y },
  };
}

test('diffTokens reports movement, damage, healing, and defeat', () => {
  const diff = diffTokens(
    [token('a', 0, 0, 10), token('b', 3, 3, 4), token('c', 5, 5, 2)],
    [token('a', 2, 0, 10), token('b', 3, 3, 9), token('c', 5, 5, 0, true)],
  );

  assert.deepEqual(diff.moved, [
    { from: { x: 0, y: 0 }, id: 'a', to: { x: 2, y: 0 } },
  ]);
  assert.deepEqual(diff.hpChanged, [
    { delta: -5, id: 'b' },
    { delta: 2, id: 'c' },
  ]);
  assert.deepEqual(diff.defeated, ['c']);
});

test('diffTokens reports appearance, removal, and revival', () => {
  const diff = diffTokens(
    [token('a', 0, 0, 0, true), token('gone', 1, 1)],
    [token('a', 0, 0, 3), token('new', 2, 2)],
  );

  assert.deepEqual(diff.appeared, ['new']);
  assert.deepEqual(diff.removed, ['gone']);
  assert.deepEqual(diff.revived, ['a']);
});

test('diffTokens ignores tokens without HP and unchanged tokens', () => {
  const diff = diffTokens([token('a', 1, 1, null)], [token('a', 1, 1, null)]);

  assert.deepEqual(diff, {
    appeared: [],
    defeated: [],
    hpChanged: [],
    moved: [],
    removed: [],
    revived: [],
  });
});

test('move duration scales with distance and is clamped', () => {
  assert.ok(getMoveDurationSeconds({ x: 0, y: 0 }, { x: 1, y: 0 }) < 0.2);
  assert.equal(getMoveDurationSeconds({ x: 0, y: 0 }, { x: 40, y: 0 }), 0.9);
  assert.ok(
    getMoveDurationSeconds({ x: 0, y: 0 }, { x: 4, y: 0 }) >
      getMoveDurationSeconds({ x: 0, y: 0 }, { x: 1, y: 0 }),
  );
});

test('interpolatePosition hits both endpoints', () => {
  const from = { x: 0, y: 0 };
  const to = { x: 4, y: 2 };

  assert.deepEqual(interpolatePosition(from, to, 0), from);
  assert.deepEqual(interpolatePosition(from, to, 1), to);
  assert.deepEqual(interpolatePosition(from, to, 0.5), { x: 2, y: 1 });
});

test('step hop and hit shake settle to rest', () => {
  assert.ok(getStepHop(0.5, 1) > 0.99);
  assert.ok(Math.abs(getStepHop(1, 3)) < 1e-9);
  assert.equal(getHitShake(1), 0);
  assert.ok(Math.abs(getHitShake(0.1)) > 0);
});
