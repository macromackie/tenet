/** Checking whether a contract folder holds a `CONTRACT.md` entry on disk. */
import { lstat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Effect, Option } from 'effect';
import { CONTRACT_FILE } from '../constants.mts';

/** Input of `hasContractFile`. */
type HasContractFileInput = { readonly directory: string; readonly root: string };

/** Map a missing `lstat` error to `false`. */
function isMissingFile(): boolean {
  return false;
}

/** Tell whether `directory/CONTRACT.md` exists on disk (even as a symlink or malformed file). */
export async function hasContractFile({ directory, root }: HasContractFileInput): Promise<boolean> {
  const disk = resolve(root, directory, CONTRACT_FILE);

  async function tryStat(): Promise<Awaited<ReturnType<typeof lstat>>> {
    return await lstat(disk);
  }

  const checking = Effect.tryPromise({ catch: isMissingFile, try: tryStat });
  const optional = Effect.option(checking);
  const found = await Effect.runPromise(optional);

  return Option.isSome(found);
}
