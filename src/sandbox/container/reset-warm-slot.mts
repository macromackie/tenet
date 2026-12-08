/** Clears a warm container slot's host-mounted project, `/tmp`, and governed-files folders between runs. */
import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Effect } from 'effect';
import { FILES_MOUNT_NAME, HOST_FS_CONCURRENCY, type WarmSlot } from './constants.mts';

type ClearDirectoryInput = Readonly<{ directory: string; keep?: string }>;

async function clearDirectory({ directory, keep }: ClearDirectoryInput): Promise<void> {
  const entries = await readdir(directory);
  const targets = entries.filter((name) => name !== keep).map((name) => join(directory, name));

  const removing = Effect.forEach(targets, (target) => Effect.promise(async () => await rm(target, { force: true, recursive: true })), {
    concurrency: HOST_FS_CONCURRENCY,
    discard: true,
  });

  await Effect.runPromise(removing);
}

/** Input of `resetWarmSlot`. */
type ResetWarmSlotInput = Readonly<{ slot: WarmSlot }>;

/** Removes all staged project files, `/tmp` writes, and governed-files lists from a warm slot on the host. */
export async function resetWarmSlot({ slot }: ResetWarmSlotInput): Promise<void> {
  await clearDirectory({ directory: slot.projectDir });
  await clearDirectory({ directory: slot.tmpDir, keep: FILES_MOUNT_NAME });
  await clearDirectory({ directory: slot.filesDir });
}
