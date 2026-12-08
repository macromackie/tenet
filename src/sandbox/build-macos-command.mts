import { mkdir, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { Effect, Result } from 'effect';
import { settle } from '../cases/index.mts';
import { buildBaseEnv } from './build-base-env.mts';
import { buildSeatbeltProfile } from './build-seatbelt-profile.mts';
import type { CommandPlan, SandboxCommand } from './command.mts';
import { readToolchainDirs } from './read-toolchain-dirs.mts';
import { SandboxUnavailable } from './sandbox-error.mts';

/** The macOS sandbox binary. */
const SANDBOX_EXEC = '/usr/bin/sandbox-exec';

const KIB = 1_024;
const MAX_FILE_BLOCKS = 4_194_304;

type MapProjectPathInput = Readonly<{ from: string; to: string; value: string }>;

/** Seatbelt cannot move the view to the project's path, so paths that name the project are pointed at the view. */
function mapProjectPath({ from, to, value }: MapProjectPathInput): string {
  if (value === from || value.startsWith(`${from}/`)) {
    return `${to}${value.slice(from.length)}`;
  }

  return value.replaceAll(from, to);
}

function buildLimitScript(plan: CommandPlan): string {
  const parts = [`ulimit -f ${String(MAX_FILE_BLOCKS)} -c 0`];

  if (plan.limits.cpuSeconds !== undefined) {
    const cpuSeconds = String(plan.limits.cpuSeconds);

    parts.push(`ulimit -t ${cpuSeconds}`);
  }

  const dataKib = Math.floor(plan.limits.memoryBytes / KIB);
  const dataText = String(dataKib);

  parts.push(`ulimit -d ${dataText} 2>/dev/null || true`);

  return `${parts.join(' && ')}; exec "$@"`;
}

/** The real path of the copy the command runs on. The macOS sandbox never mounts an overlay. */
async function readCopyRoot(plan: CommandPlan): Promise<string> {
  if (plan.view.kind !== 'copy') {
    throw new SandboxUnavailable({ message: 'the macOS sandbox runs on a copy of the project, never an overlay' });
  }

  return await realpath(plan.view.root);
}

const REALPATH_CONCURRENCY = 4;

async function resolveRealFile(path: string): Promise<string> {
  async function readReal(): Promise<string> {
    return await realpath(path);
  }

  const resolved = await settle({ run: readReal });

  return Result.getOrElse(resolved, () => path);
}

async function resolveReadableFiles(files: readonly string[]): Promise<readonly string[]> {
  const resolving = Effect.forEach(files, (file) => Effect.promise(async () => await resolveRealFile(file)), {
    concurrency: REALPATH_CONCURRENCY,
  });

  return await Effect.runPromise(resolving);
}

type BuildProfileForPlanInput = Readonly<{ plan: CommandPlan; temporaryFolder: string; view: string }>;

async function buildProfileForPlan({ plan, temporaryFolder, view }: BuildProfileForPlanInput): Promise<string> {
  const toolchains = await readToolchainDirs({ home: plan.settings.home });
  const readableFiles = await resolveReadableFiles(plan.readableFiles);

  return buildSeatbeltProfile({
    hidden: toolchains.secrets,
    readable: toolchains.dirs,
    readableFiles,
    writable: [view, temporaryFolder],
  });
}

/**
 * Build the Seatbelt command. The view and a private temporary folder are the only writable places, the home folder
 * is unreadable except its toolchain folders, and the network is denied. The list of governed files already lies in
 * the temporary folder, because the worker wrote it there.
 */
export async function buildMacosCommand(plan: CommandPlan): Promise<SandboxCommand> {
  const view = await readCopyRoot(plan);
  const scratch = await realpath(plan.scratch);
  const temporaryFolder = join(scratch, 'tmp');
  const home = join(temporaryFolder, 'home');

  await mkdir(home, { recursive: true });

  const profile = await buildProfileForPlan({ plan, temporaryFolder, view });
  const argv = plan.argv.map((value) => mapProjectPath({ from: plan.projectRoot, to: view, value }));
  const base = buildBaseEnv({ filesList: plan.filesList, home, path: plan.settings.path, temporaryFolder });

  return {
    commandArguments: ['-p', profile, '/bin/sh', '-c', buildLimitScript(plan), 'tenet-sandbox', ...argv],
    cwd: join(view, plan.cwd),
    env: { ...base, ...plan.env },
    file: SANDBOX_EXEC,
    hasStatusFd: false,
    viewRoot: view,
  };
}
