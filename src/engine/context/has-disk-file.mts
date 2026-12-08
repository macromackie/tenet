/** Checking whether a file or directory exists on disk asynchronously. */
import { stat } from 'node:fs/promises';
import { Result } from 'effect';
import { settle } from '../../cases/index.mts';

/** Input of `hasDiskFile`. */
type HasDiskFileInput = Readonly<{ path: string }>;

/** Returns `true` when `path` exists on disk and `false` otherwise. */
export async function hasDiskFile({ path }: HasDiskFileInput): Promise<boolean> {
  async function inspect(): Promise<void> {
    await stat(path);
  }

  const settled = await settle({ run: inspect });

  return Result.isSuccess(settled);
}
