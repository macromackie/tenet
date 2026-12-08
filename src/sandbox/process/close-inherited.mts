import { close } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { platform } from 'node:process';
import { promisify } from 'node:util';
import { Effect } from 'effect';
import { readText } from '../cgroup/index.mts';

/** Where Linux lists the descriptors this process holds open. */
const OPEN_FOLDER = '/proc/self/fd';

/** Where Linux says how each of them was opened. */
const INFO_FOLDER = '/proc/self/fdinfo';

/** The last of the three standard streams. */
const STDERR_FD = 2;

/** How many descriptors are looked at together. */
const CLOSE_CONCURRENCY = 16;

/**
 * Matches the flags of a descriptor that stays open when the process starts another program. The kernel writes the
 * flags in octal, and a descriptor that closes itself then has the 2 in the seventh digit from the right.
 */
const STAYS_OPEN = /^flags:\s*(?:[0-7]{1,6}|[0-7]*[0145][0-7]{6})$/mv;

const closeDescriptor = promisify(close);

/**
 * Closes a descriptor that a program this process starts would get. Node marks each descriptor it opens, and the low
 * ones it was started with, to close itself then. So one without the mark was open when this process started, and
 * nothing here reads or writes it. A descriptor that is gone by now was the one that listed the folder.
 */
async function closeWhenInherited(name: string): Promise<void> {
  const path = join(INFO_FOLDER, name);
  const info = await readText({ path });

  if (STAYS_OPEN.test(info)) {
    const fd = Number(name);

    await closeDescriptor(fd);
  }
}

/**
 * Closes the descriptors this process was started with, other than its standard streams, so that no command it starts
 * later holds one. A shell or a CI runner hands its open files to every program it starts, and the sandbox passes on
 * what it is given. One pass is enough, because the process opens none of this kind itself. Only Linux lists the
 * descriptors, and nothing is closed elsewhere.
 */
export async function closeInherited(): Promise<void> {
  if (platform !== 'linux') {
    return;
  }

  const names = await readdir(OPEN_FOLDER);
  const extra = names.filter((name) => Number(name) > STDERR_FD);
  const closing = Effect.forEach(extra, (name) => Effect.promise(async () => await closeWhenInherited(name)), { concurrency: CLOSE_CONCURRENCY, discard: true });

  await Effect.runPromise(closing);
}
