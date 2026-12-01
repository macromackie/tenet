/** Writes a small project into a fresh temp folder. */

import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

/** Input of `writeProject`: each file as a path relative to the project root and its text. */
export type WriteProjectInput = { readonly files: readonly (readonly [string, string])[] };

/** Returns the project root. */
export async function writeProject({ files }: WriteProjectInput): Promise<string> {
  const base = tmpdir();
  const prefix = join(base, 'lead-');
  const root = await mkdtemp(prefix);

  for (const [path, text] of files) {
    const absolute = join(root, path);
    const folder = dirname(absolute);

    // oxlint-disable-next-line no-await-in-loop -- Files are written one at a time, so their folders exist before them.
    await mkdir(folder, { recursive: true });

    // oxlint-disable-next-line no-await-in-loop -- Files are written one at a time, so their folders exist before them.
    await writeFile(absolute, text);
  }

  return root;
}
