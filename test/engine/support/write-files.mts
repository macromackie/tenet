/** Writing multiple relative files inside a test project directory. */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Effect } from 'effect';

/** Input of `writeFiles`. */
type WriteFilesInput = Readonly<{
  files: Readonly<Record<string, string>>;
  root: string;
}>;

type WriteOneInput = Readonly<{ content: string; path: string; root: string }>;

async function writeOneFile({ content, path, root }: WriteOneInput): Promise<void> {
  const full = join(root, path);
  const parent = dirname(full);

  await mkdir(parent, { recursive: true });
  await writeFile(full, content, 'utf-8');
}

/** Writes every relative path in `files` under `root`, creating parent folders as needed. */
export async function writeFiles({ files, root }: WriteFilesInput): Promise<void> {
  const entries = Object.entries(files);

  const work = Effect.forEach(
    entries,
    ([path, content]) => Effect.promise(async () => await writeOneFile({ content, path, root })),
    { concurrency: 1 },
  );

  await Effect.runPromise(work);
}
