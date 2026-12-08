/** Reads project files for a prompt, each cut to a bound, and binary files named but not shown. */

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ShownFile } from './types.mts';

/** Input of `readShownFiles`. `files` are relative to `root`. */
type ReadShownFilesInput = {
  readonly files: readonly string[];
  readonly maxFileBytes: number;
  readonly root: string;
};

type ShowBytesInput = { readonly bytes: Buffer; readonly maxFileBytes: number };

const NUL = 0;

/** The text a prompt shows for one file's bytes. */
function showBytes({ bytes, maxFileBytes }: ShowBytesInput): string {
  if (bytes.includes(NUL)) {
    return `(binary file of ${String(bytes.length)} bytes, not shown)`;
  }

  const shown = bytes.subarray(0, maxFileBytes).toString('utf-8');

  if (bytes.length <= maxFileBytes) {
    return shown;
  }

  return `${shown}\n(cut at ${String(maxFileBytes)} of ${String(bytes.length)} bytes: call read for the rest)`;
}

/** Reads each file in order. */
export async function readShownFiles({ files, maxFileBytes, root }: ReadShownFilesInput): Promise<readonly ShownFile[]> {
  const shown: ShownFile[] = [];

  for (const path of files) {
    const absolute = join(root, path);
    // oxlint-disable-next-line no-await-in-loop -- Files are read one at a time, so a prompt never holds more than one unbounded file in memory.
    const bytes = await readFile(absolute);
    const text = showBytes({ bytes, maxFileBytes });

    shown.push({ bytes: bytes.length, path, text });
  }

  return shown;
}
