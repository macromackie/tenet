/** Validates a run's working folder and prepares its scratch folder and optional governed-files list. */
import { mkdir, writeFile } from 'node:fs/promises';
import { isAbsolute, join, normalize, sep } from 'node:path';
import { Option, Result } from 'effect';
import { findViewPath, readEntry } from '../cases/index.mts';
import type { IsolatedInput } from '../protocol/index.mts';
import { type CommandPlan, FILES_LIST, type SandboxCommand } from './command.mts';
import type { View } from './overlay/index.mts';

/** Prepared scratch directory and optional governed-files list for one sandboxed command. */
export type PreparedScratchInput = Readonly<{ filesList: CommandPlan['filesList']; scratch: string }>;

/** Input of `prepareRunScratch`. */
type PrepareRunScratchInput = Readonly<{
  build: (prepared: PreparedScratchInput) => Promise<Result.Result<SandboxCommand, string>>;
  input: IsolatedInput;
  view: View;
}>;

type HasFolderInput = Readonly<{ path: string; view: View }>;

async function hasFolder({ path, view }: HasFolderInput): Promise<boolean> {
  const normal = normalize(path);

  if (normal.startsWith('..') || isAbsolute(normal)) {
    return false;
  }

  const viewPath = normal.split(sep).join('/');
  const located = await findViewPath({ layers: view.layers, path: viewPath });

  if (Option.isNone(located)) {
    return false;
  }

  const found = await readEntry({ path: located.value, shouldFollow: true });

  return Option.exists(found, (info) => info.isDirectory());
}

type WriteFilesListInput = Readonly<{ files: IsolatedInput['files']; scratch: string }>;

async function writeFilesList({ files, scratch }: WriteFilesListInput): Promise<CommandPlan['filesList']> {
  if (files === undefined) {
    return Option.none();
  }

  const temporaryFolder = join(scratch, 'tmp');
  const list = join(temporaryFolder, FILES_LIST);
  const text = files.map((file) => `${file}\n`).join('');

  await mkdir(temporaryFolder);
  await writeFile(list, text);

  return Option.some(list);
}

/** Checks that `cwd` exists inside `view`, creates scratch + `tenet-files.txt`, and invokes `build`. */
export async function prepareRunScratch({ build, input, view }: PrepareRunScratchInput): Promise<Result.Result<SandboxCommand, string>> {
  const hasCwd = await hasFolder({ path: input.cwd, view });
  const missing = `the working folder ${JSON.stringify(input.cwd)} does not exist in the view`;

  if (!hasCwd) {
    return Result.fail(missing);
  }

  const scratch = join(view.layers.directory, 'scratch');

  await mkdir(scratch);

  const filesList = await writeFilesList({ files: input.files, scratch });

  return await build({ filesList, scratch });
}
