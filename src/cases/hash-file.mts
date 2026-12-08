import { readFile } from 'node:fs/promises';
import { hashBytes } from './hash-bytes.mts';

/** Input of a file hash. */
type HashFileInput = Readonly<{ path: string }>;

/** Hash one file's bytes as they are. */
export async function hashFile({ path }: HashFileInput): Promise<string> {
  const bytes = await readFile(path);

  return hashBytes({ bytes });
}
