/** Writing one asset file under `assets/` if its bytes differ from disk. */
import { readFile } from 'node:fs/promises';
import { Effect, Option } from 'effect';
import { ASSETS_DIRECTORY } from '../constants.mts';
import type { FileChange, PackSyncError } from '../types.mts';
import { resolveSafeAsset } from './resolve-safe-asset.mts';
import { writeFileEffect } from './write-file-effect.mts';

/** Input of `writeAsset`. */
type WriteAssetInput = { readonly bytes: Uint8Array; readonly directory: string; readonly relative: string; readonly root: string };

/** Map a missing file read error to `Option.none()`. */
function readMissingBytes(): Option.Option<never> {
  return Option.none();
}

/** Read existing bytes at `disk`, returning `Option.none()` when absent. */
function readExistingBytes(disk: string): Effect.Effect<Option.Option<Buffer>> {
  async function tryRead(): Promise<Buffer> {
    return await readFile(disk);
  }

  const attempt = Effect.tryPromise({ catch: readMissingBytes, try: tryRead });

  return Effect.option(attempt);
}

/** Write `bytes` to `directory/assets/<relative>` unless the file already holds identical bytes. */
export function writeAsset({ bytes, directory, relative, root }: WriteAssetInput): Effect.Effect<FileChange, PackSyncError> {
  return Effect.gen(function* () {
    const disk = yield* resolveSafeAsset({ directory, relative, root });
    const shown = `${directory}/${ASSETS_DIRECTORY}/${relative}`;
    const current = yield* readExistingBytes(disk);
    const expected = Buffer.from(bytes);

    if (Option.isSome(current) && current.value.equals(expected)) {
      return 'unchanged' as const;
    }

    yield* writeFileEffect({ content: bytes, disk, shown });

    return 'changed' as const;
  });
}
