import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { TestContext } from 'node:test';

/** Files of a nested project: those inside the project, and those beside it that no check may see. */
export type MakeNestedProjectInput = Readonly<{
  context: TestContext;
  files: Readonly<Record<string, string>>;
  outside: Readonly<Record<string, string>>;
}>;

/** A temporary folder that holds `project/` and a sibling `outside/`, removed when the test ends. */
export type NestedProject = Readonly<{ outside: string; parent: string; root: string }>;

type WriteFilesInput = Readonly<{ directory: string; files: Readonly<Record<string, string>> }>;

async function writeFiles({ directory, files }: WriteFilesInput): Promise<void> {
  for (const [path, text] of Object.entries(files)) {
    const file = join(directory, path);

    const parent = dirname(file);

    // oxlint-disable-next-line no-await-in-loop -- Files are few, so they are written in order.
    await mkdir(parent, { recursive: true });
    // oxlint-disable-next-line no-await-in-loop -- Files are few, so they are written in order.
    await writeFile(file, text);
  }
}

/** Create a project folder and a folder beside it, each with the given files. */
export async function makeNestedProject({ context, files, outside }: MakeNestedProjectInput): Promise<NestedProject> {
  const temp = tmpdir();
  const prefix = join(temp, 'tenet-redteam-');
  const parent = await mkdtemp(prefix);
  const root = join(parent, 'project');
  const beside = join(parent, 'outside');

  context.after(async () => {
    await rm(parent, { force: true, recursive: true });
  });

  await writeFiles({ directory: root, files });
  await writeFiles({ directory: beside, files: outside });

  return { outside: beside, parent, root };
}
