/** Removing an unedited pack contract folder while optionally preserving its `assets/notes.md`. */
import { rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Effect, Option } from 'effect';
import { ASSETS_DIRECTORY, CONTRACT_FILE, IO_CONCURRENCY, NOTES_FILE } from '../constants.mts';
import type { PackSyncError } from '../types.mts';
import { listAssets } from './list-assets.mts';
import { type FsFailure, mapFsFailure } from './map-fs-failure.mts';
import { removeAsset } from './remove-asset.mts';
import { removeEmptyDir } from './remove-empty-dir.mts';

/** Input of `removeContract`. */
type RemoveContractInput = { readonly directory: string; readonly keepNotes: boolean; readonly root: string };

type DocumentTargetInput = { readonly directory: string; readonly root: string };

/** Ignore `ENOENT` when deleting `CONTRACT.md`, failing on any other filesystem error. */
function handleDocumentFailure(failure: FsFailure): Effect.Effect<void, PackSyncError> {
  if (Option.isSome(failure.code) && failure.code.value === 'ENOENT') {
    return Effect.void;
  }

  return Effect.fail(failure.error);
}

/** Succeed with void after removing `CONTRACT.md`. */
function finishDocumentRemove(): Effect.Effect<void, PackSyncError> {
  return Effect.void;
}

/** Delete `CONTRACT.md`, ignoring `ENOENT`. */
function removeDocumentFile({ directory, root }: DocumentTargetInput): Effect.Effect<void, PackSyncError> {
  const documentPath = resolve(root, directory, CONTRACT_FILE);
  const shownDoc = `${directory}/${CONTRACT_FILE}`;

  function onError(error: unknown): FsFailure {
    return mapFsFailure({ error, fallback: 'cannot remove contract', path: shownDoc });
  }

  async function tryRemove(): Promise<void> {
    await rm(documentPath);
  }

  const deleting = Effect.tryPromise({ catch: onError, try: tryRemove });

  return Effect.matchEffect(deleting, { onFailure: handleDocumentFailure, onSuccess: finishDocumentRemove });
}

/** Remove `CONTRACT.md` and every file under `assets/` (except `assets/notes.md` when `keepNotes`). */
export async function removeContract({ directory, keepNotes, root }: RemoveContractInput): Promise<void> {
  const program = Effect.gen(function* () {
    yield* removeDocumentFile({ directory, root });

    const assets = yield* listAssets({ directory, folder: '', root });
    const toDelete = assets.filter((file) => !(keepNotes && file === NOTES_FILE));

    yield* Effect.forEach(toDelete, (relative) => removeAsset({ directory, relative, root }), { concurrency: IO_CONCURRENCY });

    const assetsDisk = resolve(root, directory, ASSETS_DIRECTORY);
    const dirDisk = resolve(root, directory);

    yield* removeEmptyDir({ shown: `${directory}/${ASSETS_DIRECTORY}`, target: assetsDisk });
    yield* removeEmptyDir({ shown: directory, target: dirDisk });
  });

  await Effect.runPromise(program);
}
