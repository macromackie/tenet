import { chmod, readdir, utimes } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { Effect, Option } from 'effect';
import { readEntry } from '../read-entry.mts';

/** A mode's permission bits, below its file type bits. */
const MODE_BITS = 4_096;
const MATCH_CONCURRENCY = 8;

/** Input of `matchUpperFolders`: the project, and the upper layer laid over it. */
type MatchUpperFoldersInput = Readonly<{ project: string; upper: string }>;

type MatchOneInput = Readonly<{ folder: string; project: string; upper: string }>;

async function matchOne({ folder, project, upper }: MatchOneInput): Promise<void> {
  const rel = relative(upper, folder);
  const lower = join(project, rel);

  const found = await readEntry({ path: lower, shouldFollow: false });

  if (Option.isNone(found) || !found.value.isDirectory()) {
    return;
  }

  await chmod(folder, found.value.mode % MODE_BITS);
  await utimes(folder, found.value.atime, found.value.mtime);
}

/**
 * Give each folder of the upper layer that the project also has the project folder's mode and times. Such a folder
 * shows the content of both layers, and it then looks as it does in the project.
 */
export async function matchUpperFolders({ project, upper }: MatchUpperFoldersInput): Promise<void> {
  const entries = await readdir(upper, { recursive: true, withFileTypes: true });
  const nested = entries.filter((entry) => entry.isDirectory()).map((entry) => join(entry.parentPath, entry.name));
  const folders = [upper, ...nested];

  const matching = Effect.forEach(folders, (folder) => Effect.promise(async () => await matchOne({ folder, project, upper })), {
    concurrency: MATCH_CONCURRENCY,
    discard: true,
  });

  await Effect.runPromise(matching);
}
