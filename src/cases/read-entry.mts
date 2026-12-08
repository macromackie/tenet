import type { Stats } from 'node:fs';
import { lstat, stat } from 'node:fs/promises';
import { type Option, Result } from 'effect';
import { settle } from './settle.mts';

/** Input of `readEntry`: a path, and whether a link there is followed to what it names. */
type ReadEntryInput = Readonly<{ path: string; shouldFollow: boolean }>;

/** The entry at a path, or none when there is none. A link is read as a link unless `follow` is set. */
export async function readEntry({ shouldFollow, path }: ReadEntryInput): Promise<Option.Option<Stats>> {
  async function readInfo(): Promise<Stats> {
    if (shouldFollow) {
      return await stat(path);
    }

    return await lstat(path);
  }

  const found = await settle({ run: readInfo });

  return Result.getSuccess(found);
}
