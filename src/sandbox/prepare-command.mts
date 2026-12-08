import { mkdir, writeFile } from 'node:fs/promises';
import { isAbsolute, join, normalize, sep } from 'node:path';
import { Option, Result } from 'effect';
import { findViewPath, readEntry } from '../cases/index.mts';
import type { IsolatedInput } from '../protocol/index.mts';
import { buildCommand } from './build-command.mts';
import { type CommandPlan, FILES_LIST, type SandboxCommand } from './command.mts';
import type { ResolvedLimits } from './limits.mts';
import type { View } from './overlay/index.mts';
import { resolveCheckCommand, type ResolvedCheckCommand } from './resolve-check-command.mts';

/** Input of command preparation: the caller's input, the settings, the built view and the run's control group. */
export type PrepareCommandInput = Readonly<{
  cgroup: CommandPlan['cgroup'];
  input: IsolatedInput;
  limits: ResolvedLimits;
  settings: CommandPlan['settings'];
  view: View;
}>;

async function makeScratch(view: View): Promise<string> {
  const scratch = join(view.layers.directory, 'scratch');

  await mkdir(scratch);

  return scratch;
}

type WriteFilesListInput = Readonly<{ files: IsolatedInput['files']; scratch: string }>;

/** Write the governed files, each ended by a line feed, to the list in the run's temporary folder, outside the view. */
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

/** Input of `hasFolder`: a path relative to the project root, as a run names it, and the view. */
type HasFolderInput = Readonly<{ path: string; view: View }>;

/** Says whether the view shows a folder at a path relative to the project root, following links on the host. */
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

const HOST_BACKENDS: ReadonlySet<CommandPlan['settings']['backend']> = new Set(['linux', 'macos']);

type ResolvePlanCommandInput = Readonly<{
  argv: readonly string[];
  env: Readonly<Record<string, string>>;
  settings: CommandPlan['settings'];
}>;

/** Rewrite host-executed `node` checks to the compiled Bun binary; containers bring their own toolchain. */
async function resolvePlanCommand({ argv, env, settings }: ResolvePlanCommandInput): Promise<ResolvedCheckCommand> {
  if (HOST_BACKENDS.has(settings.backend)) {
    return await resolveCheckCommand({ argv, env, path: settings.path });
  }

  return { argv, env, readableFiles: [] };
}

/** Check the working folder and build the backend's command, or say why the run cannot start. */
export async function prepareCommand({ cgroup, input, limits, settings, view }: PrepareCommandInput): Promise<Result.Result<SandboxCommand, string>> {
  const hasCwd = await hasFolder({ path: input.cwd, view });
  const missing = `the working folder ${JSON.stringify(input.cwd)} does not exist in the view`;

  if (!hasCwd) {
    return Result.fail(missing);
  }

  const scratch = await makeScratch(view);
  const filesList = await writeFilesList({ files: input.files, scratch });
  const resolved = await resolvePlanCommand({ argv: input.argv, env: input.env ?? {}, settings });

  const plan = {
    argv: resolved.argv,
    cgroup,
    cwd: input.cwd,
    env: resolved.env,
    filesList,
    limits,
    projectRoot: view.layers.project,
    readableFiles: resolved.readableFiles,
    scratch,
    settings,
    view: view.mount,
  };

  return await buildCommand(plan);
}
