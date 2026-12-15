import assert from 'node:assert/strict';
import test from 'node:test';

import { resolveRequestedRendererKind } from './frame';
import {
  FLOATING_NUMBER_DURATION_MS,
  createRestingMotion,
  detectHpChanges,
  easeOutCubic,
  getDefeatProgress,
  getHitIntensity,
  getMotionDurationMs,
  retargetTokenMotion,
  sampleFloatingNumber,
  sampleTokenMotion,
  toFloatingNumber,
} from './token-motion';

test('easing is clamped and monotonic', () => {
  assert.equal(easeOutCubic(-1), 0);
  assert.equal(easeOutCubic(0), 0);
  assert.equal(easeOutCubic(1), 1);
  assert.equal(easeOutCubic(2), 1);
  assert.ok(easeOutCubic(0.3) < easeOutCubic(0.6));
});

test('a resting token is drawn exactly on its cell', () => {
  const motion = createRestingMotion({ x: 3, y: 4 }, 1000);

  assert.deepEqual(sampleTokenMotion(motion, 5000), {
    lift: 0,
    progress: 1,
    x: 3,
    y: 4,
  });
});

test('the first sighting of a token does not animate it in from anywhere', () => {
  const motion = retargetTokenMotion(undefined, { x: 7, y: 2 }, 0);

  assert.equal(motion.durationMs, 0);
  assert.deepEqual(sampleTokenMotion(motion, 0), {
    lift: 0,
    progress: 1,
    x: 7,
    y: 2,
  });
});

test('a move glides between cells and always lands on the reported cell', () => {
  const start = createRestingMotion({ x: 0, y: 0 }, 0);
  const motion = retargetTokenMotion(start, { x: 4, y: 0 }, 100);
  const middle = sampleTokenMotion(motion, 100 + motion.durationMs / 2);
  const end = sampleTokenMotion(motion, 100 + motion.durationMs);

  assert.ok(middle.x > 0 && middle.x < 4, `mid x was ${middle.x}`);
  assert.ok(middle.lift > 0, 'a step lifts the token');
  assert.deepEqual(end, { lift: 0, progress: 1, x: 4, y: 0 });
});

test('the same target again keeps the motion that is already running', () => {
  const start = createRestingMotion({ x: 0, y: 0 }, 0);
  const motion = retargetTokenMotion(start, { x: 2, y: 2 }, 0);

  assert.equal(retargetTokenMotion(motion, { x: 2, y: 2 }, 50), motion);
});

test('retargeting mid-flight starts from where the token is drawn', () => {
  const start = createRestingMotion({ x: 0, y: 0 }, 0);
  const first = retargetTokenMotion(start, { x: 6, y: 0 }, 0);
  const at = first.durationMs / 2;
  const drawn = sampleTokenMotion(first, at);
  const second = retargetTokenMotion(first, { x: 6, y: 3 }, at);

  assert.deepEqual(second.from, { x: drawn.x, y: drawn.y });
  assert.deepEqual(sampleTokenMotion(second, at), {
    lift: 0,
    progress: 0,
    x: drawn.x,
    y: drawn.y,
  });
});

test('long moves are capped so a reposition never crawls', () => {
  assert.equal(getMotionDurationMs({ x: 0, y: 0 }, { x: 0, y: 0 }), 0);
  assert.ok(getMotionDurationMs({ x: 0, y: 0 }, { x: 1, y: 0 }) < 300);
  assert.equal(getMotionDurationMs({ x: 0, y: 0 }, { x: 90, y: 90 }), 650);
});

test('hp changes are reported only for tokens whose earlier hp was seen', () => {
  const previous = new Map([
    ['a', 10],
    ['b', 5],
    ['c', 8],
  ]);

  assert.deepEqual(
    detectHpChanges(previous, [
      { hp: { current: 6 }, id: 'a' },
      { hp: { current: 9 }, id: 'b' },
      { hp: { current: 8 }, id: 'c' },
      { hp: { current: 1 }, id: 'new' },
      { hp: null, id: 'unknown' },
    ]),
    [
      { delta: -4, tokenId: 'a' },
      { delta: 4, tokenId: 'b' },
    ],
  );
});

test('floating numbers are signed, rise, and expire', () => {
  const damage = toFloatingNumber({ delta: -7, tokenId: 'a' }, 0);
  const heal = toFloatingNumber({ delta: 3, tokenId: 'a' }, 0);

  assert.equal(damage.text, '-7');
  assert.equal(damage.kind, 'damage');
  assert.equal(heal.text, '+3');
  assert.equal(heal.kind, 'heal');

  const early = sampleFloatingNumber(damage, 100);
  const late = sampleFloatingNumber(damage, 900);

  assert.ok(early && late && late.rise > early.rise);
  assert.ok(late.alpha < 1);
  assert.equal(sampleFloatingNumber(damage, FLOATING_NUMBER_DURATION_MS), null);
});

test('hit intensity peaks on impact and fades to nothing', () => {
  assert.equal(getHitIntensity(undefined, 10), 0);
  assert.equal(getHitIntensity(100, 100), 1);
  assert.ok(getHitIntensity(100, 250) < 1);
  assert.equal(getHitIntensity(100, 1000), 0);
});

test('WebGL is the default renderer and canvas is opt-in', () => {
  assert.equal(resolveRequestedRendererKind(''), 'pixi');
  assert.equal(resolveRequestedRendererKind('?renderer=pixi'), 'pixi');
  assert.equal(resolveRequestedRendererKind('?renderer=canvas'), 'canvas2d');
  assert.equal(resolveRequestedRendererKind('?renderer=canvas2d'), 'canvas2d');
  assert.equal(resolveRequestedRendererKind('?renderer=bogus'), 'pixi');
});

test('defeat collapse eases to its final state and skips tokens seen already down', () => {
  assert.equal(getDefeatProgress(undefined, 0), 1);
  assert.equal(getDefeatProgress(100, 100), 0);
  assert.ok(getDefeatProgress(100, 250) > 0 && getDefeatProgress(100, 250) < 1);
  assert.equal(getDefeatProgress(100, 100 + 450), 1);
});
