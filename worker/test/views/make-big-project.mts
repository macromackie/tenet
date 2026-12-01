import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { makeProject } from '../sandbox/index.mts';

/** The size of the project's ignored folder: far more than a view of the project may write. */
export const BIG_BYTES = 32 * 1_024 * 1_024;

/** Input of `makeBigProject`: the test's context. */
export type MakeBigProjectInput = Readonly<{ context: TestContext }>;

/** Make a project with one small source file and a large ignored folder, as a project with its dependencies has. */
export async function makeBigProject({ context }: MakeBigProjectInput): Promise<string> {
  const root = await makeProject({ context, files: { '.gitignore': 'node_modules/\n', 'src/a.txt': 'a\n' } });
  const folder = join(root, 'node_modules', 'big');
  const file = join(folder, 'big.bin');
  const bytes = Buffer.alloc(BIG_BYTES, 1);

  await mkdir(folder, { recursive: true });
  await writeFile(file, bytes);

  return root;
}
