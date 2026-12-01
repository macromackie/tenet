import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { Effect, Option } from 'effect';
import { readEntry } from '../../cases/index.mts';

/** How many views are looked at together. */
const READ_CONCURRENCY = 8;

/**
 * Says whether a command runs in one of the views in the temporary folder: its view holds the command's output file.
 * Only that one file is looked for in each view, because the user who made an overlay cannot read the work folder the
 * kernel keeps inside it.
 */
export async function hasStarted(temp: string): Promise<boolean> {
  const views = await readdir(temp);
  const files = views.map((view) => join(temp, view, 'output.log'));
  const reading = Effect.forEach(files, (path) => Effect.promise(async () => await readEntry({ path, shouldFollow: false })), { concurrency: READ_CONCURRENCY });
  const entries = await Effect.runPromise(reading);

  return entries.some((entry) => Option.isSome(entry));
}
