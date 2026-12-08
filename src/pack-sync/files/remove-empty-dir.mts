/** Removing an empty directory while ignoring missing or non-empty directory errors. */
import { rmdir } from 'node:fs/promises';
import { Effect, Option } from 'effect';
import type { PackSyncError } from '../types.mts';
import { type FsFailure, mapFsFailure } from './map-fs-failure.mts';

const IGNORED_RMDIR_CODES: ReadonlySet<string> = new Set(['ENOENT', 'ENOTEMPTY']);

/** Input of `removeEmptyDir`. */
type RemoveEmptyDirInput = { readonly shown: string; readonly target: string };

/** Ignore `ENOENT` and `ENOTEMPTY`, failing on any other filesystem error. */
function handleRmdirFailure(failure: FsFailure): Effect.Effect<void, PackSyncError> {
  if (Option.isSome(failure.code) && IGNORED_RMDIR_CODES.has(failure.code.value)) {
    return Effect.void;
  }

  return Effect.fail(failure.error);
}

/** Succeed with void after removing an empty directory. */
function finishRmdir(): Effect.Effect<void, PackSyncError> {
  return Effect.void;
}

/** Remove an empty folder, ignoring `ENOENT` and `ENOTEMPTY`. */
export function removeEmptyDir({ shown, target }: RemoveEmptyDirInput): Effect.Effect<void, PackSyncError> {
  function onError(error: unknown): FsFailure {
    return mapFsFailure({ error, path: shown });
  }

  async function tryRemoveDir(): Promise<void> {
    await rmdir(target);
  }

  const attempt = Effect.tryPromise({ catch: onError, try: tryRemoveDir });

  return Effect.matchEffect(attempt, { onFailure: handleRmdirFailure, onSuccess: finishRmdir });
}
