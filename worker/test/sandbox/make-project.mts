import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { TestContext } from 'node:test';

/** Input of a disposable project: file paths relative to the root, mapped to their text. */
export type MakeProjectInput = Readonly<{ context: TestContext; files: Readonly<Record<string, string>> }>;

/** Create a disposable project folder with the given files, removed when the test ends. */
export async function makeProject({ context, files }: MakeProjectInput): Promise<string> {
  const temp = tmpdir();
  const prefix = join(temp, 'tenet-test-');
  const root = await mkdtemp(prefix);

  context.after(async () => {
    await rm(root, { force: true, recursive: true });
  });

  for (const [path, text] of Object.entries(files)) {
    const file = join(root, path);
    const parent = dirname(file);

    // oxlint-disable-next-line no-await-in-loop -- Files are few and written in order, so a sequential loop keeps the helper simple.
    await mkdir(parent, { recursive: true });
    // oxlint-disable-next-line no-await-in-loop -- Files are few and written in order, so a sequential loop keeps the helper simple.
    await writeFile(file, text);
  }

  return root;
}
