/** Removing the check files a keeper wrote during an exam or a maintain that no check still needs. */
import { rm } from 'node:fs/promises';
import { Effect } from 'effect';
import { readContractPath } from '../../cases/index.mts';
import type { Contract, Event } from '../../protocol/index.mts';

/** Unneeded check files are removed one after another. */
const REMOVE_CONCURRENCY = 1;

/**
 * Input of `removeUnneededChecks`. `events` are the exam's events so far, whose `wrote` events name the files the
 * keeper wrote. `existingPaths` and `neededPaths` are paths under `assets/`: the check files on disk before any exam
 * of the contract started, and the files of the checks still to be examined or listed.
 */
type RemoveUnneededChecksInput = {
  readonly contract: Contract;
  readonly events: readonly Event[];
  readonly existingPaths: ReadonlySet<string>;
  readonly neededPaths: ReadonlySet<string>;
  readonly root: string;
};

/** Input of `listUnneeded`. */
type ListUnneededInput = Omit<RemoveUnneededChecksInput, 'root'>;

/** The paths from the project root of the check files the exam wrote that neither existed before it nor are needed. */
function listUnneeded({ contract, events, existingPaths, neededPaths }: ListUnneededInput): ReadonlySet<string> {
  const assets = `${contract.dir}/assets/`;

  const written = events.flatMap((event) => {
    if (event.event !== 'wrote' || !event.path.startsWith(`${assets}checks/`)) {
      return [];
    }

    return [event.path];
  });

  const unneeded = written.filter((path) => {
    const inside = path.slice(assets.length);

    return !existingPaths.has(inside) && !neededPaths.has(inside);
  });

  return new Set(unneeded);
}

/**
 * Removes each check file the keeper wrote during the exam that did not exist before the contract's exams and that no
 * check still needs, from the contract's folder wherever it is on disk. A file that existed before belongs to an
 * earlier exam and stays. Returns the events without the `wrote` event of each removed file.
 */
export async function removeUnneededChecks(input: RemoveUnneededChecksInput): Promise<readonly Event[]> {
  const { contract, events, root } = input;
  const unneededPaths = listUnneeded(input);

  async function removeFile(path: string): Promise<void> {
    const inside = path.slice(contract.dir.length + 1);
    const file = readContractPath({ contract, path: inside, root });

    await rm(file, { force: true });
  }

  const removing = Effect.forEach(unneededPaths, (path) => Effect.promise(async () => await removeFile(path)), { concurrency: REMOVE_CONCURRENCY });

  await Effect.runPromise(removing);

  return events.filter((event) => event.event !== 'wrote' || !unneededPaths.has(event.path));
}
