import assert from 'node:assert/strict';
import test from 'node:test';

import { runSerializedSceneWrite } from './scene-write-queue.js';

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });

  return { promise, resolve };
}

test('writes for one session run one at a time, in arrival order', async () => {
  const log: string[] = [];
  const gate = deferred();

  const first = runSerializedSceneWrite('ABC123', async () => {
    log.push('first:start');
    await gate.promise;
    log.push('first:end');
  });
  const second = runSerializedSceneWrite('ABC123', async () => {
    log.push('second:start');
  });

  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(log, ['first:start'], 'the second waits for the first');

  gate.resolve();
  await Promise.all([first, second]);
  assert.deepEqual(log, ['first:start', 'first:end', 'second:start']);
});

test('different sessions do not wait for each other', async () => {
  const gate = deferred();
  let otherRan = false;

  const blocked = runSerializedSceneWrite('ABC123', () => gate.promise);

  await runSerializedSceneWrite('XYZ789', async () => {
    otherRan = true;
  });

  assert.equal(otherRan, true);
  gate.resolve();
  await blocked;
});

test('a failed write releases the lane and still reports its error', async () => {
  await assert.rejects(
    runSerializedSceneWrite('ABC123', async () => {
      throw new Error('boom');
    }),
    /boom/,
  );

  assert.equal(await runSerializedSceneWrite('ABC123', async () => 7), 7);
});
