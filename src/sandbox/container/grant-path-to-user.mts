/** Hands a host path (and its descendants when a directory) to the container user when the worker runs as root. */
import { lchown, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { Effect } from 'effect';
import type { ContainerUser } from './read-container-user.mts';

const CHOWN_CONCURRENCY = 16;

/** Input of `grantPathToUser`. */
type GrantPathToUserInput = Readonly<{ path: string; user: ContainerUser }>;

/** Hands a host directory and all of its descendants to `user` when the worker runs as root. */
export async function grantPathToUser({ path, user }: GrantPathToUserInput): Promise<void> {
  if (!user.doesHandCopy) {
    return;
  }

  const entries = await readdir(path, { recursive: true, withFileTypes: true });
  const paths = [path, ...entries.map((entry) => join(entry.parentPath, entry.name))];

  const chowning = Effect.forEach(paths, (entryPath) => Effect.promise(async () => await lchown(entryPath, user.uid, user.gid)), {
    concurrency: CHOWN_CONCURRENCY,
    discard: true,
  });

  await Effect.runPromise(chowning);
}
