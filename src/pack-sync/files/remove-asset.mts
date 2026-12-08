/** Removing one file under `assets/` and pruning any empty parent directories it leaves behind. */
import { rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Effect, Option } from 'effect';
import { ASSETS_DIRECTORY, NOT_FOUND } from '../constants.mts';
import type { FileChange, PackSyncError } from '../types.mts';
import { type FsFailure, mapFsFailure } from './map-fs-failure.mts';
import { removeEmptyDir } from './remove-empty-dir.mts';
import { resolveSafeAsset } from './resolve-safe-asset.mts';

/** Input of `removeAsset`. */
type RemoveAssetInput = { readonly directory: string; readonly relative: string; readonly root: string };

type ParentsInput = RemoveAssetInput;

/** Ignore `ENOENT` on removal, failing on any other filesystem error. */
function handleRemoveFailure(failure: FsFailure): Effect.Effect<FileChange, PackSyncError> {
  if (Option.isSome(failure.code) && failure.code.value === 'ENOENT') {
    return Effect.succeed('unchanged' as const);
  }

  return Effect.fail(failure.error);
}

/** Propagate a successful `FileChange` result. */
function finishRemove(result: FileChange): Effect.Effect<FileChange, PackSyncError> {
  return Effect.succeed(result);
}

/** Prune empty parent folders of `relative` upward toward `assets/`. */
function pruneEmptyParents({ directory, relative, root }: ParentsInput): Effect.Effect<void, PackSyncError> {
  return Effect.gen(function* () {
    const slash = relative.lastIndexOf('/');

    if (slash === NOT_FOUND) {
      return;
    }

    const parent = relative.slice(0, slash);
    const shown = `${directory}/${ASSETS_DIRECTORY}/${parent}`;
    const target = resolve(root, directory, ASSETS_DIRECTORY, parent);

    yield* removeEmptyDir({ shown, target });
    yield* pruneEmptyParents({ directory, relative: parent, root });
  });
}

/** Remove `directory/assets/<relative>` and any empty parent folders under `assets/`. */
export function removeAsset({ directory, relative, root }: RemoveAssetInput): Effect.Effect<FileChange, PackSyncError> {
  return Effect.gen(function* () {
    const disk = yield* resolveSafeAsset({ directory, relative, root });
    const shown = `${directory}/${ASSETS_DIRECTORY}/${relative}`;

    function onError(error: unknown): FsFailure {
      return mapFsFailure({ error, fallback: 'filesystem remove failed', path: shown });
    }

    async function tryRemove(): Promise<FileChange> {
      await rm(disk);

      return 'changed';
    }

    const deleting = Effect.tryPromise({ catch: onError, try: tryRemove });
    const change = yield* Effect.matchEffect(deleting, { onFailure: handleRemoveFailure, onSuccess: finishRemove });

    yield* pruneEmptyParents({ directory, relative, root });

    return change;
  });
}
