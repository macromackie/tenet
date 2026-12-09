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

type ToolchainDirs = Awaited<ReturnType<typeof readToolchainDirs>>;
type BuildProfileForPlanInput = Readonly<{ plan: CommandPlan; temporaryFolder: string; toolchains: ToolchainDirs; view: string }>;
type BuildToolchainEnvInput = Readonly<{ hostHomes: readonly string[]; toolchains: ToolchainDirs }>;

/** Matches a macOS or POSIX user-home prefix inside a PATH entry (e.g. `/Users/alice/.local/share/mise/...`). */
const PATH_HOME_PATTERN = /^(?<home>\/(?:Users|home)\/[^\/]+)\//v;

function readPathHomes(pathValue: string): readonly string[] {
  const homes: string[] = [];

  for (const segment of pathValue.split(':')) {
    const matched = PATH_HOME_PATTERN.exec(segment);
    const home = matched?.groups?.['home'];

    if (home !== undefined) {
      homes.push(home);
    }
  }

  return homes;
}

function readHostHomes(plan: CommandPlan): readonly string[] {
  const pathHomes = readPathHomes(plan.settings.path);
  const allHomes = [plan.settings.home, ...pathHomes].filter((entry) => entry.length > 0);

  return [...new Set(allHomes)];
}

async function readMacosToolchains(plan: CommandPlan): Promise<Readonly<{ hostHomes: readonly string[]; toolchains: ToolchainDirs }>> {
  const hostHomes = readHostHomes(plan);
  const toolchains = await readToolchainDirs({ home: plan.settings.home, homes: hostHomes });

  return { hostHomes, toolchains };
}

const DIRECT_TOOLCHAIN_ENV = [
  ['CARGO_HOME', '.cargo'],
  ['RUSTUP_HOME', '.rustup'],
  ['UV_CACHE_DIR', '.cache/uv'],
] as const;

type GoEnvInput = Readonly<{ hostHome: string; openedDirs: ReadonlySet<string> }>;

function readGoToolchainEntries({ hostHome, openedDirs }: GoEnvInput): readonly (readonly [string, string])[] {
  const entries: (readonly [string, string])[] = [];
  const goDir = join(hostHome, 'go');

  if (openedDirs.has(goDir)) {
    const goModCache = join(goDir, 'pkg', 'mod');

    entries.push(['GOPATH', goDir], ['GOMODCACHE', goModCache]);
  }

  const goCache = [join(hostHome, 'Library/Caches/go-build'), join(hostHome, '.cache/go-build')].find((dir) => openedDirs.has(dir));

  if (goCache !== undefined) {
    entries.push(['GOCACHE', goCache]);
  }

  return entries;
}

/** Maps real host toolchain cache directories Seatbelt opened read-only into env vars when `HOME` points at scratch. */
function buildToolchainEnv({ hostHomes, toolchains }: BuildToolchainEnvInput): Readonly<Record<string, string>> {
  const openedDirs = new Set(toolchains.dirs);
  const goEntries = hostHomes.flatMap((hostHome) => readGoToolchainEntries({ hostHome, openedDirs }));

  const directEntries = hostHomes.flatMap((hostHome) =>
    DIRECT_TOOLCHAIN_ENV.flatMap(([envKey, relDir]): readonly (readonly [string, string])[] => {
      const fullDir = join(hostHome, relDir);

      if (openedDirs.has(fullDir)) {
        return [[envKey, fullDir]];
      }

      return [];
    }),
  );

  // ast-grep-ignore: object-from-entries-typescript -- Environment maps are plain records passed to child_process.
  return Object.fromEntries([...goEntries, ...directEntries]);
}

async function buildProfileForPlan({ plan, temporaryFolder, toolchains, view }: BuildProfileForPlanInput): Promise<string> {
  const readableFiles = await resolveReadableFiles(plan.readableFiles);

  return buildSeatbeltProfile({
    hidden: toolchains.secrets,
    readable: toolchains.dirs,
    readableFiles,
    writable: [view, temporaryFolder],
  });
}

type BuildMacosEnvInput = Readonly<{ home: string; hostHomes: readonly string[]; plan: CommandPlan; temporaryFolder: string; toolchains: ToolchainDirs }>;

function buildMacosEnv({ home, hostHomes, plan, temporaryFolder, toolchains }: BuildMacosEnvInput): Readonly<Record<string, string>> {
  const base = buildBaseEnv({ filesList: plan.filesList, home, path: plan.settings.path, temporaryFolder });
  const toolchainEnv = buildToolchainEnv({ hostHomes, toolchains });

  return { ...base, ...toolchainEnv, ...plan.env };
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

  const { hostHomes, toolchains } = await readMacosToolchains(plan);
  const profile = await buildProfileForPlan({ plan, temporaryFolder, toolchains, view });
  const argv = plan.argv.map((value) => mapProjectPath({ from: plan.projectRoot, to: view, value }));
  const env = buildMacosEnv({ home, hostHomes, plan, temporaryFolder, toolchains });

  return {
    commandArguments: ['-p', profile, '/bin/sh', '-c', buildLimitScript(plan), 'tenet-sandbox', ...argv],
    cwd: join(view, plan.cwd),
    env,
    file: SANDBOX_EXEC,
    hasStatusFd: false,
    viewRoot: view,
  };
}
