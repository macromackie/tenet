/** Listing all files inside a contract folder's `assets/` subfolder. */
import type { Dirent } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Effect, Option } from 'effect';
import { ASSETS_DIRECTORY, IO_CONCURRENCY } from '../constants.mts';
import type { PackSyncError } from '../types.mts';
import { type FsFailure, mapFsFailure } from './map-fs-failure.mts';

/** Input of `listAssets`. */
type ListAssetsInput = { readonly directory: string; readonly folder: string; readonly root: string };

type CollectInput = { readonly directory: string; readonly inside: string; readonly root: string };
type JoinInput = { readonly child: string; readonly prefix: string };

/** Join a relative prefix and child name with `/`. */
function joinRelative({ child, prefix }: JoinInput): string {
  if (prefix.length === 0) {
    return child;
  }

  return `${prefix}/${child}`;
}

/** Return an empty entry list on `ENOENT`, failing on any other filesystem error. */
function handleReadDirFailure(failure: FsFailure): Effect.Effect<readonly Dirent[], PackSyncError> {
  if (Option.isSome(failure.code) && failure.code.value === 'ENOENT') {
    const empty: readonly Dirent[] = [];

    return Effect.succeed(empty);
  }

  return Effect.fail(failure.error);
}

/** Succeed with the directory entries returned by `readdir`. */
function finishReadDir(found: readonly Dirent[]): Effect.Effect<readonly Dirent[], PackSyncError> {
  return Effect.succeed(found);
}

/** Recursively collect every file path under `directory/assets/<inside>`. */
function collectPaths({ directory, inside, root }: CollectInput): Effect.Effect<readonly string[], PackSyncError> {
  return Effect.gen(function* () {
    const target = resolve(root, directory, ASSETS_DIRECTORY, inside);
    const shown = `${directory}/${ASSETS_DIRECTORY}`;

    function onReadError(error: unknown): FsFailure {
      return mapFsFailure({ error, fallback: 'cannot list assets', path: shown });
    }

    async function tryReadDir(): Promise<readonly Dirent[]> {
      return await readdir(target, { withFileTypes: true });
    }

    const reading = Effect.tryPromise({ catch: onReadError, try: tryReadDir });
    const entries = yield* Effect.matchEffect(reading, { onFailure: handleReadDirFailure, onSuccess: finishReadDir });

    const nested = yield* Effect.forEach(
      entries,
      (entry) => {
        const relative = joinRelative({ child: entry.name, prefix: inside });

        if (entry.isDirectory()) {
          return collectPaths({ directory, inside: relative, root });
        }

        const single: readonly string[] = [relative];

        return Effect.succeed(single);
      },
      { concurrency: IO_CONCURRENCY },
    );

    return nested.flat();
  });
}

/** List every file under `directory/assets/<folder>`, relative to `assets/`, sorted. */
export function listAssets({ directory, folder, root }: ListAssetsInput): Effect.Effect<readonly string[], PackSyncError> {
  const collected = collectPaths({ directory, inside: folder, root });

  return Effect.map(collected, (found) => found.toSorted());
}
