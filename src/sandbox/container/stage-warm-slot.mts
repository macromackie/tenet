/** Stages a fresh copy view and optional governed-files list into an exclusive warm container slot. */
import { randomUUID } from 'node:crypto';
import { readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join, posix } from 'node:path';
import { Effect, Option } from 'effect';
import { type CopyViewMount, FILES_MOUNT_TARGET, HOST_FS_CONCURRENCY, type WarmSlot } from './constants.mts';
import { grantPathToUser } from './grant-path-to-user.mts';

type MoveEntryInput = Readonly<{ destinationDir: string; name: string; sourceDir: string }>;

async function moveEntry({ destinationDir, name, sourceDir }: MoveEntryInput): Promise<void> {
  const from = join(sourceDir, name);
  const to = join(destinationDir, name);

  await rename(from, to);
}

type WriteStagedFilesInput = Readonly<{ filesDir: string; filesList: Option.Option<string> }>;

async function writeStagedFiles({ filesDir, filesList }: WriteStagedFilesInput): Promise<Option.Option<string>> {
  if (Option.isNone(filesList)) {
    return Option.none();
  }

  const fileName = `${randomUUID()}.txt`;
  const text = await readFile(filesList.value, 'utf-8');
  const destination = join(filesDir, fileName);
  const containerPath = posix.join(FILES_MOUNT_TARGET, fileName);

  await writeFile(destination, text);

  return Option.some(containerPath);
}

/** Input of `prepareWarmSlot`. */
type PrepareWarmSlotInput = Readonly<{ filesList: Option.Option<string>; mount: CopyViewMount; slot: WarmSlot }>;

/**
 * Moves a fresh copy view into the warm slot's mounted project folder via `rename` and writes a unique governed-files
 * file inside the slot's read-only files directory. Returns the container path for `TENET_FILES` when `filesList` is set.
 */
export async function prepareWarmSlot({ filesList, mount, slot }: PrepareWarmSlotInput): Promise<Option.Option<string>> {
  await grantPathToUser({ path: mount.root, user: slot.user });

  const allEntries = await readdir(mount.root);
  const entries = allEntries.filter((name) => !slot.pinnedDirs.has(name));

  const moving = Effect.forEach(entries, (name) => Effect.promise(async () => await moveEntry({ destinationDir: slot.projectDir, name, sourceDir: mount.root })), {
    concurrency: HOST_FS_CONCURRENCY,
    discard: true,
  });

  await Effect.runPromise(moving);

  return await writeStagedFiles({ filesDir: slot.filesDir, filesList });
}
