import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { chmod, lstat, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Result } from 'effect';
import { settle } from '../settle.mts';

/** How long the stop of what uses a view, such as a container, may take. */
const STOP_TIMEOUT_MS = 10_000;

/** Mode applied when unlocking unreadable overlayfs work directories before removal. */
const WRITABLE_DIRECTORY_MODE = 0o700;

/** Input of `removeViewDirectory`: the view folder and an optional host stop command. */
type RemoveViewDirectoryInput = Readonly<{ directory: string; stop?: readonly string[] }>;

/** Run a view's stop command, when it has one, and wait for it to end, however it ends. */
async function runStopCommand(stop: readonly string[]): Promise<void> {
  const [file, ...commandArguments] = stop;

  if (file === undefined) {
    return;
  }

  const child = execFile(file, commandArguments, { timeout: STOP_TIMEOUT_MS });

  async function waitForExit(): Promise<void> {
    await once(child, 'exit');
  }

  await settle({ run: waitForExit });
}

/** Make a directory and its descendant directories owner-rwx without following symlinks. */
async function unlockDirectory(directory: string): Promise<void> {
  async function readStats() {
    return await lstat(directory);
  }

  const stats = await settle({ run: readStats });

  if (Result.isFailure(stats) || !stats.success.isDirectory()) {
    return;
  }

  await chmod(directory, WRITABLE_DIRECTORY_MODE);

  const entries = await readdir(directory);

  for (const name of entries) {
    const child = join(directory, name);

    // oxlint-disable-next-line no-await-in-loop -- Fallback cleanup runs only when rm hits an unreadable directory.
    await unlockDirectory(child);
  }
}

/** Stop what still uses a view, then remove its folder, unlocking Linux overlayfs `0o000` workdirs if needed. */
export async function removeViewDirectory({ directory, stop = [] }: RemoveViewDirectoryInput): Promise<void> {
  await runStopCommand(stop);

  async function deleteTree(): Promise<void> {
    await rm(directory, { force: true, recursive: true });
  }

  const removed = await settle({ run: deleteTree });

  if (Result.isSuccess(removed)) {
    return;
  }

  await unlockDirectory(directory);
  await deleteTree();
}
