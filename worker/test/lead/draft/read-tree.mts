/** Reads every file under a folder with its text, so a test can see that nothing moved. */

import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

/** Input of `readTree`. */
export type ReadTreeInput = { readonly root: string };

type ReadOneInput = { readonly path: string; readonly root: string };

async function readOne({ path, root }: ReadOneInput): Promise<readonly [string, string]> {
  const full = join(root, path);
  const text = await readFile(full, 'utf-8');

  return [path, text];
}

/** Every file under `root` as a path relative to it and its text, sorted by path. */
export async function readTree({ root }: ReadTreeInput): Promise<readonly (readonly [string, string])[]> {
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  const files = entries.filter((entry) => entry.isFile());
  const paths = files.map((entry) => join(entry.parentPath, entry.name).slice(root.length + 1));
  const sorted = paths.toSorted();
  const tree: (readonly [string, string])[] = [];

  for (const path of sorted) {
    // oxlint-disable-next-line no-await-in-loop -- Files are read one at a time; a test tree holds a handful.
    const entry = await readOne({ path, root });

    tree.push(entry);
  }

  return tree;
}
