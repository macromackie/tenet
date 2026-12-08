/** Clears a warm container slot in O(1) via atomic `rename` into a per-slot trash folder for async reaping. */
import { randomUUID } from 'node:crypto';
import { mkdir, readdir, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { Effect } from 'effect';
import { FILES_MOUNT_NAME, HOST_FS_CONCURRENCY, type WarmSlot } from './constants.mts';

type MoveToTrashInput = Readonly<{
  batchDir: string;
  directory: string;
  keptNames: ReadonlySet<string>;
  prefix: string;
}>;

type RenameEntryInput = Readonly<{ batchDir: string; directory: string; name: string; prefix: string }>;

const EMPTY_NAMES: ReadonlySet<string> = new Set();
const FILES_MOUNT_NAMES: ReadonlySet<string> = new Set([FILES_MOUNT_NAME]);

async function renameEntry({ batchDir, directory, name, prefix }: RenameEntryInput): Promise<void> {
  const source = join(directory, name);
  const destination = join(batchDir, `${prefix}-${name}`);

  await rename(source, destination);
}

async function moveDirectoryEntries({ batchDir, directory, keptNames, prefix }: MoveToTrashInput): Promise<void> {
  const entries = await readdir(directory);
  const movable = entries.filter((name) => !keptNames.has(name));

  if (movable.length === 0) {
    return;
  }

  const moving = Effect.forEach(
    movable,
    (name) => Effect.promise(async () => await renameEntry({ batchDir, directory, name, prefix })),
    { concurrency: HOST_FS_CONCURRENCY, discard: true },
  );

  await Effect.runPromise(moving);
}

/** Input of `resetWarmSlot`. */
type ResetWarmSlotInput = Readonly<{ slot: WarmSlot }>;

/**
 * Atomically moves all staged project files, `/tmp` writes, governed-files lists, and `node_modules/.cache` writes
 * out of the warm slot into a fresh trash batch directory. Returns the batch directory path for background deletion.
 */
export async function resetWarmSlot({ slot }: ResetWarmSlotInput): Promise<string> {
  const batchId = randomUUID();
  const batchDir = join(slot.trashDir, batchId);

  await mkdir(batchDir);
  await moveDirectoryEntries({ batchDir, directory: slot.projectDir, keptNames: slot.pinnedDirs, prefix: 'p' });
  await moveDirectoryEntries({ batchDir, directory: slot.tmpDir, keptNames: FILES_MOUNT_NAMES, prefix: 't' });
  await moveDirectoryEntries({ batchDir, directory: slot.filesDir, keptNames: EMPTY_NAMES, prefix: 'f' });
  await moveDirectoryEntries({ batchDir, directory: slot.nodeCacheDir, keptNames: EMPTY_NAMES, prefix: 'c' });

  return batchDir;
}
