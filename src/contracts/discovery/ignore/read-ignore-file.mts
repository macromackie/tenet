/** Reading an optional `.gitignore` or `.git/info/exclude` file into compiled ignore rules. */
import { readFile } from 'node:fs/promises';
import { Result } from 'effect';
import { settle } from '../../../cases/index.mts';
import { type IgnoreRule, parseGitignore } from './parse-gitignore.mts';

/** Input of `readIgnoreFile`. */
type ReadIgnoreFileInput = Readonly<{ base: string; disk: string }>;

/** Reads a gitignore file if present, returning an empty rule list when unreadable or absent. */
export async function readIgnoreFile({ base, disk }: ReadIgnoreFileInput): Promise<readonly IgnoreRule[]> {
  async function readText(): Promise<string> {
    return await readFile(disk, 'utf-8');
  }

  const settled = await settle({ run: readText });

  if (Result.isFailure(settled)) {
    return [];
  }

  return parseGitignore({ base, text: settled.success });
}
