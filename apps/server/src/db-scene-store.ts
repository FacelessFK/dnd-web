import type { SceneRecordDatabase, StoredSceneRecordDocument } from '@dnd/db';
import type { Scene, SceneId } from '@dnd/shared';

import { SceneStoreError, type SceneRepository } from './scene-store.js';

export class DbBackedSceneStore implements SceneRepository {
  private readonly scenes: Map<SceneId, Scene>;
  /** Scenes this store has written - for a transaction fork, its changes. */
  private readonly written = new Set<SceneId>();

  private constructor(
    private readonly database: SceneRecordDatabase,
    scenes: Map<SceneId, Scene>,
  ) {
    this.scenes = scenes;
  }

  static async fromDatabase(
    database: SceneRecordDatabase,
  ): Promise<DbBackedSceneStore> {
    const rows = await database.listSceneRecords();
    const scenes = new Map<SceneId, Scene>();

    for (const row of rows) {
      scenes.set(row.sceneId, structuredClone(row.record));
    }

    return new DbBackedSceneStore(database, scenes);
  }

  async createScene(scene: Scene): Promise<Scene> {
    const row = await this.database.upsertSceneRecord({
      record: this.toDocument(scene),
      sceneId: scene.id,
      sessionId: scene.sessionId,
    });
    const storedScene = this.fromDocument(row.record);

    this.scenes.set(storedScene.id, this.clone(storedScene));
    this.written.add(storedScene.id);

    return storedScene;
  }

  forkForTransaction(database: SceneRecordDatabase): DbBackedSceneStore {
    return new DbBackedSceneStore(database, this.cloneScenes());
  }

  getScene(sceneId: SceneId): Scene {
    const scene = this.scenes.get(sceneId);

    if (!scene) {
      throw new SceneStoreError(
        'scene_not_found',
        `Scene "${sceneId}" does not exist.`,
      );
    }

    return this.clone(scene);
  }

  async saveScene(scene: Scene): Promise<Scene> {
    const row = await this.database.updateSceneRecord({
      record: this.toDocument(scene),
      sceneId: scene.id,
      sessionId: scene.sessionId,
    });

    if (!row) {
      throw new SceneStoreError(
        'scene_not_found',
        `Scene "${scene.id}" does not exist.`,
      );
    }

    const storedScene = this.fromDocument(row.record);

    this.scenes.set(storedScene.id, this.clone(storedScene));
    this.written.add(storedScene.id);

    return storedScene;
  }

  cloneScenes(): Map<SceneId, Scene> {
    return new Map(
      [...this.scenes.entries()].map(([sceneId, scene]) => [
        sceneId,
        this.clone(scene),
      ]),
    );
  }

  /**
   * The scenes this store wrote, as they now stand. On a transaction fork that
   * is exactly what the transaction changed - nothing it merely read.
   */
  changedScenes(): Map<SceneId, Scene> {
    return new Map(
      [...this.written].flatMap((sceneId) => {
        const scene = this.scenes.get(sceneId);

        return scene ? [[sceneId, this.clone(scene)] as const] : [];
      }),
    );
  }

  /**
   * Merge scenes a committed transaction wrote into the shared cache, and
   * touch nothing else.
   *
   * This used to replace the whole cache with the transaction's fork, which
   * was a copy taken when the transaction *started*. A transaction that
   * overlapped another's commit then put every scene back the way it had been
   * - and the M1 browser acceptance caught the result: a creature the GM had
   * just re-concealed reached a Player's frame, because the projection was
   * handed a scene from before the conceal. Concealment is only as good as
   * the scene it is applied to.
   */
  applyCommittedScenes(scenes: Map<SceneId, Scene>): void {
    for (const [sceneId, scene] of scenes) {
      this.scenes.set(sceneId, this.clone(scene));
    }
  }

  private toDocument(scene: Scene): StoredSceneRecordDocument {
    return this.clone(scene);
  }

  private fromDocument(document: StoredSceneRecordDocument): Scene {
    return {
      ...this.clone(document),
      entities: document.entities.map((entity) => ({
        ...this.clone(entity),
        combatant: entity.combatant ? this.clone(entity.combatant) : null,
        transition: entity.transition ? this.clone(entity.transition) : null,
      })),
    };
  }

  private clone<T>(value: T): T {
    return structuredClone(value);
  }
}
