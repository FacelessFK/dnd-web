/**
 * One scene-writing transaction at a time per session.
 *
 * Scene and combat transactions each fork the scene cache, mutate their copy,
 * and write whole scene records back. Two of them overlapping on one session
 * means the later commit writes a scene copied before the earlier commit
 * landed - so a conceal can be undone in the database by an attack that
 * started a moment before it, and the creature reaches a Player's frame
 * again. Running them one after another per session closes that, together
 * with the merge-only cache commit in `DbBackedSceneStore`.
 *
 * In-process only, which matches the server: SSE subscribers and the scene
 * cache are process-local, and multi-process coordination is not claimed.
 * A command without a session ID shares one global lane.
 */
const lanes = new Map<string, Promise<void>>();

export async function runSerializedSceneWrite<T>(
  sessionId: string | null,
  work: () => Promise<T>,
): Promise<T> {
  const key = sessionId ?? '';
  const previous = lanes.get(key) ?? Promise.resolve();
  let release!: () => void;
  const finished = new Promise<void>((resolve) => {
    release = resolve;
  });
  const tail = previous.then(() => finished);

  lanes.set(key, tail);
  await previous;

  try {
    return await work();
  } finally {
    release();

    if (lanes.get(key) === tail) {
      lanes.delete(key);
    }
  }
}
