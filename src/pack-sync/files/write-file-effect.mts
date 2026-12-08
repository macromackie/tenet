/** Creating parent directories and writing a file to disk with `PackSyncError` mapping. */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { Effect } from 'effect';
import type { PackSyncError } from '../types.mts';
import { mapFsFailure } from './map-fs-failure.mts';

/** Input of `writeFileEffect`. */
type WriteFileEffectInput = { readonly content: Uint8Array | string; readonly disk: string; readonly shown: string };

/** Create parent directories of `disk` and write `content`, mapping failures to `PackSyncError`. */
export function writeFileEffect({ content, disk, shown }: WriteFileEffectInput): Effect.Effect<void, PackSyncError> {
  function onError(error: unknown): PackSyncError {
    return mapFsFailure({ error, fallback: 'filesystem write failed', path: shown }).error;
  }

  async function tryWrite(): Promise<void> {
    const parent = dirname(disk);

    await mkdir(parent, { recursive: true });

    if (typeof content === 'string') {
      await writeFile(disk, content, 'utf-8');

      return;
    }

    await writeFile(disk, content);
  }

  return Effect.tryPromise({ catch: onError, try: tryWrite });
}
