import type { Dirent } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { Result } from 'effect';
import { settle } from '../settle.mts';

/** Read a folder's direct entries with file types, returning an empty list when the folder cannot be read. */
export async function readDirectoryEntries(directory: string): Promise<readonly Dirent[]> {
  async function readFolder(): Promise<readonly Dirent[]> {
    return await readdir(directory, { withFileTypes: true });
  }

  const found = await settle({ run: readFolder });

  return Result.getOrElse(found, () => []);
}
