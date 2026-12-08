import { readFile } from 'node:fs/promises';
import { Result } from 'effect';
import { settle } from '../../cases/index.mts';

/** Input of `readText`. */
type ReadTextInput = Readonly<{ path: string }>;

/** The text of a control group or process file, or the empty string when it cannot be read. */
export async function readText({ path }: ReadTextInput): Promise<string> {
  async function readPath(): Promise<string> {
    return await readFile(path, 'utf-8');
  }

  const read = await settle({ run: readPath });

  return Result.getOrElse(read, () => '');
}
