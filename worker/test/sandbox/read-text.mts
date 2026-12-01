import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

/** Input of a text read: a path relative to a folder. */
export type ReadTextInput = Readonly<{ path: string; root: string }>;

/** Read a file under a folder as UTF-8 text. */
export async function readText({ path, root }: ReadTextInput): Promise<string> {
  const file = join(root, path);

  return await readFile(file, 'utf-8');
}
