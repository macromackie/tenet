/** Reading an optional text file inside a test project directory. */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Option, Result } from 'effect';
import { settle } from 'tenet/cases';

/** Input of `readProjectFile`. */
type ReadProjectFileInput = Readonly<{
  path: string;
  root: string;
}>;

/** Reads `path` relative to `root`, returning `Option.none()` if the file does not exist. */
export async function readProjectFile({ path, root }: ReadProjectFileInput): Promise<Option.Option<string>> {
  const full = join(root, path);

  async function readDisk(): Promise<string> {
    return await readFile(full, 'utf-8');
  }

  const settled = await settle({ run: readDisk });

  if (Result.isFailure(settled)) {
    return Option.none();
  }

  return Option.some(settled.success);
}
