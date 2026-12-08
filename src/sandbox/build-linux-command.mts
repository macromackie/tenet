import { readlink } from 'node:fs/promises';
import { join } from 'node:path';
import { Effect, Option } from 'effect';
import { readEntry } from '../cases/index.mts';
import { buildBaseEnv } from './build-base-env.mts';
import { buildJoinCommand } from './cgroup/index.mts';
import { type CommandPlan, FILES_LIST, type SandboxCommand } from './command.mts';
import { MAX_FILE_BYTES, MAX_OPEN_FILES, MAX_PROCESSES, SCRATCH_BYTES } from './limits.mts';
import { buildOverlayCommand, type ViewMount } from './overlay/index.mts';
import { readToolchainDirs } from './read-toolchain-dirs.mts';

/** The bubblewrap binary. */
const BWRAP = '/usr/bin/bwrap';

/** The prlimit binary, from util-linux. */
const PRLIMIT = '/usr/bin/prlimit';

const STATUS_FD = '3';
const SCRATCH_SIZE = String(SCRATCH_BYTES);
const TOP_LEVEL_LINKS = ['/bin', '/lib', '/lib32', '/lib64', '/libx32', '/sbin'] as const;
const SYSTEM_DIRS = ['/etc', '/nix', '/opt'] as const;
const SYSTEM_SECRETS = ['/etc/gshadow', '/etc/shadow'] as const;
const TOP_LEVEL_CONCURRENCY = 6;
const TEMPORARY_FOLDER = '/tmp';
const TEMPORARY_MOUNT = ['--size', SCRATCH_SIZE, '--tmpfs', TEMPORARY_FOLDER] as const;

const ISOLATION = [
  '--unshare-all',
  '--new-session',
  '--die-with-parent',
  '--clearenv',
  '--cap-drop',
  'ALL',
  '--json-status-fd',
  STATUS_FD,
  '--ro-bind',
  '/usr',
  '/usr',
] as const;

async function buildTopLevelMount(path: string): Promise<readonly string[]> {
  const found = await readEntry({ path, shouldFollow: false });

  if (Option.isNone(found)) {
    return [];
  }

  if (found.value.isSymbolicLink()) {
    const target = await readlink(path);

    return ['--symlink', target, path];
  }

  return ['--ro-bind', path, path];
}

async function buildSystemMounts(): Promise<readonly string[]> {
  const links = Effect.forEach(TOP_LEVEL_LINKS, (path) => Effect.promise(async () => await buildTopLevelMount(path)), {
    concurrency: TOP_LEVEL_CONCURRENCY,
  });

  const linkMounts = await Effect.runPromise(links);
  const dirs = SYSTEM_DIRS.flatMap((path) => ['--ro-bind-try', path, path]);
  const masks = SYSTEM_SECRETS.flatMap((path) => ['--ro-bind-try', '/dev/null', path]);

  return [...linkMounts.flat(), ...dirs, ...masks, '--proc', '/proc', '--dev', '/dev'];
}

async function buildHomeMounts(home: string): Promise<readonly string[]> {
  const { dirs, secrets } = await readToolchainDirs({ home });
  const binds = dirs.flatMap((directory) => ['--ro-bind', directory, directory]);
  const masks = secrets.flatMap((secret) => ['--ro-bind', '/dev/null', secret]);

  return ['--size', SCRATCH_SIZE, '--tmpfs', home, ...binds, ...masks];
}

/** The list of governed files, when there is one, is bound read-only into the private `/tmp`. */
function buildFilesListMount(plan: CommandPlan): readonly string[] {
  const mounts = Option.map(plan.filesList, (list) => ['--ro-bind', list, join(TEMPORARY_FOLDER, FILES_LIST)]);

  return Option.getOrElse(mounts, () => []);
}

/** Extra host files the command needs to execute, such as a compiled Bun binary outside system folders. */
function buildReadableFileMounts(plan: CommandPlan): readonly string[] {
  return plan.readableFiles.flatMap((file) => ['--ro-bind', file, file]);
}

function buildEnvFlags(plan: CommandPlan): readonly string[] {
  const base = buildBaseEnv({ filesList: plan.filesList, home: plan.settings.home, path: plan.settings.path, temporaryFolder: TEMPORARY_FOLDER });
  const merged = { ...base, ...plan.env };

  return Object.entries(merged).flatMap(([key, value]) => ['--setenv', key, value]);
}

/** The host folder bubblewrap binds at the project's path: the copy, or the overlay mounted just before it starts. */
function readViewSource(mount: ViewMount): string {
  if (mount.kind === 'copy') {
    return mount.root;
  }

  return mount.merged;
}

/** Memory and processes are limited by the run's control group when there is one, and by resource limits otherwise. */
function buildFallbackArguments(plan: CommandPlan): readonly string[] {
  if (Option.isSome(plan.cgroup)) {
    return [];
  }

  return [`--data=${String(plan.limits.memoryBytes)}`, `--nproc=${String(MAX_PROCESSES)}`];
}

function buildLimitArguments(plan: CommandPlan): readonly string[] {
  const fallback = buildFallbackArguments(plan);
  const commandArguments = [PRLIMIT, ...fallback, `--nofile=${String(MAX_OPEN_FILES)}`, `--fsize=${String(MAX_FILE_BYTES)}`, '--core=0'];

  if (plan.limits.cpuSeconds !== undefined) {
    const cpuSeconds = String(plan.limits.cpuSeconds);
    const cpu = `--cpu=${cpuSeconds}`;

    commandArguments.push(cpu);
  }

  return [...commandArguments, '--'];
}

/**
 * Build the bubblewrap command: new namespaces with no network, system folders read-only, a private `/tmp` and home
 * with toolchains read-only, the list of governed files read-only in `/tmp`, and the writable view bound at the
 * project's own path. An overlay view is mounted in a new user and mount namespace just before bubblewrap starts in
 * it. Memory and processes are limited by the run's control group, which bubblewrap joins before it starts. Without one, memory is limited through
 * `RLIMIT_DATA`, which leaves address space reservations such as WebAssembly's alone, and processes through
 * `RLIMIT_NPROC`, which does not hold a process that runs as root.
 */
export async function buildLinuxCommand(plan: CommandPlan): Promise<SandboxCommand> {
  const system = await buildSystemMounts();
  const home = await buildHomeMounts(plan.settings.home);

  const project = ['--bind', readViewSource(plan.view), plan.projectRoot, '--chdir', join(plan.projectRoot, plan.cwd)];
  const inside = [...buildEnvFlags(plan), '--', ...buildLimitArguments(plan), ...plan.argv];

  const bwrapArguments = [
    ...ISOLATION,
    ...system,
    ...TEMPORARY_MOUNT,
    ...buildFilesListMount(plan),
    ...home,
    ...buildReadableFileMounts(plan),
    ...project,
    ...inside,
  ];

  const command = buildOverlayCommand({ commandArguments: bwrapArguments, file: BWRAP, mount: plan.view });

  if (Option.isNone(plan.cgroup)) {
    return { ...command, env: { PATH: plan.settings.path }, hasStatusFd: true };
  }

  const joined = buildJoinCommand({ ...command, cgroup: plan.cgroup.value });

  return { ...joined, env: { PATH: plan.settings.path }, hasStatusFd: true };
}
