/** Checking that a relative path under `assets/` is plain and crosses no symbolic links. */
import { lstat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Effect, Option } from 'effect';
import { buildSyncError } from '../build-sync-error.mts';
import { ASSETS_DIRECTORY } from '../constants.mts';
import type { PackSyncError } from '../types.mts';

const REFUSED_SEGMENTS: ReadonlySet<string> = new Set(['', '.', '..']);

/** Input of `resolveSafeAsset`. */
type ResolveSafeAssetInput = { readonly directory: string; readonly relative: string; readonly root: string };

type StepInput = { readonly directory: string; readonly inside: string; readonly root: string };

/** Map a missing `lstat` error to `Option.none()`. */
function readMissingStep(): Option.Option<never> {
  return Option.none();
}

/** Verify one path prefix under `assets/` is not a symbolic link. */
function verifyStepNotLink({ directory, inside, root }: StepInput): Effect.Effect<void, PackSyncError> {
  return Effect.gen(function* () {
    const stepDisk = resolve(root, directory, ASSETS_DIRECTORY, inside);

    async function tryStat(): Promise<Awaited<ReturnType<typeof lstat>>> {
      return await lstat(stepDisk);
    }

    const statAttempt = Effect.tryPromise({ catch: readMissingStep, try: tryStat });
    const info = yield* Effect.option(statAttempt);

    if (Option.isSome(info) && info.value.isSymbolicLink()) {
      const shown = `${directory}/${ASSETS_DIRECTORY}/${inside}`;
      const error = buildSyncError({ problem: { message: 'the path is a link, which a contract file never follows', path: shown } });

      return yield* Effect.fail(error);
    }
  });
}

/** Verify `relative` is a plain path inside `assets/` with no symlinks along the way and return its disk path. */
export function resolveSafeAsset({ directory, relative, root }: ResolveSafeAssetInput): Effect.Effect<string, PackSyncError> {
  return Effect.gen(function* () {
    const shown = `${directory}/${ASSETS_DIRECTORY}/${relative}`;
    const segments = relative.split('/');
    const isPlain = !relative.includes('\\') && segments.every((segment) => !REFUSED_SEGMENTS.has(segment));

    if (!isPlain) {
      const message = `${JSON.stringify(relative)} is not a plain path inside the ${JSON.stringify(ASSETS_DIRECTORY)} folder`;
      const error = buildSyncError({ problem: { message, path: shown } });

      return yield* Effect.fail(error);
    }

    const prefixes = [...segments.keys()].map((index) => segments.slice(0, index + 1).join('/'));

    yield* Effect.forEach(prefixes, (inside) => verifyStepNotLink({ directory, inside, root }), { concurrency: 1 });

    return resolve(root, directory, ASSETS_DIRECTORY, relative);
  });
}
