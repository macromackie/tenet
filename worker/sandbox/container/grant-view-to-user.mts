import { lchown, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { Effect } from 'effect';
import type { ViewMount } from '../overlay/index.mts';
import type { ContainerUser } from './read-container-user.mts';

/** Ownership changes run a few at a time. */
const CHOWN_CONCURRENCY = 16;

/** Input of `grantViewToUser`: the view, and the user the check runs as. */
type GrantViewToUserInput = Readonly<{ mount: ViewMount; user: ContainerUser }>;

/** The host folder that holds what the worker wrote for the view: the whole copy, or an overlay's upper layer. */
function readWritten(mount: ViewMount): string {
  if (mount.kind === 'copy') {
    return mount.root;
  }

  return mount.upper;
}

/**
 * Hand what a worker that runs as root wrote for the view, and every file and link in it, to the check's user, without
 * following links, so the check can write it. For an overlay that is only the case's own files, because an overlay is
 * used only when the check's user owns the project.
 */
export async function grantViewToUser({ mount, user }: GrantViewToUserInput): Promise<void> {
  if (!user.doesHandCopy) {
    return;
  }

  const written = readWritten(mount);
  const entries = await readdir(written, { recursive: true, withFileTypes: true });
  const paths = [written, ...entries.map((entry) => join(entry.parentPath, entry.name))];

  const chowning = Effect.forEach(paths, (path) => Effect.promise(async () => await lchown(path, user.uid, user.gid)), {
    concurrency: CHOWN_CONCURRENCY,
    discard: true,
  });

  await Effect.runPromise(chowning);
}
