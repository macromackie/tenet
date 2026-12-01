/** Reads the size of each file to survey, so jobs can be planned within their byte bound. */

import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { SizedFile } from './plan-batches.mts';

/** Input of `readSizes`. `files` are relative to `root`. */
type ReadSizesInput = { readonly files: readonly string[]; readonly root: string };

/** Returns each file with its size in bytes, in the same order. */
export async function readSizes({ files, root }: ReadSizesInput): Promise<readonly SizedFile[]> {
  const sized: SizedFile[] = [];

  for (const path of files) {
    const absolute = join(root, path);
    // oxlint-disable-next-line no-await-in-loop -- Sizes are read one at a time, so a large project never holds thousands of open file handles.
    const stats = await stat(absolute);

    sized.push({ bytes: stats.size, path });
  }

  return sized;
}
