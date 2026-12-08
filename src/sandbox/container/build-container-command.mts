import { randomUUID } from 'node:crypto';
import { lchown, readdir } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { Effect, Option } from 'effect';
import { buildBaseEnv } from '../build-base-env.mts';
import { type CommandPlan, FILES_LIST, type SandboxCommand } from '../command.mts';
import { MAX_OPEN_FILES, MAX_PROCESSES, SCRATCH_BYTES } from '../limits.mts';
import { buildVolumeArguments, type ViewMount } from '../overlay/index.mts';
import { SandboxUnavailable } from '../sandbox-error.mts';
import { type ContainerUser, readContainerUser } from './read-container-user.mts';

/** The Docker command line tool, found on `PATH`. */
const DOCKER = 'docker';

const SCRATCH_DIRECTORY = '/tmp';
const SCRATCH_SIZE = String(SCRATCH_BYTES);
const CHOWN_CONCURRENCY = 16;

/** No capabilities, and no way to gain privileges through a set-user-id file. */
const HARDENING = ['--cap-drop=ALL', '--security-opt=no-new-privileges'] as const;

type GrantViewToUserInput = Readonly<{ mount: ViewMount; user: ContainerUser }>;

function readWritten(mount: ViewMount): string {
  if (mount.kind === 'copy') {
    return mount.root;
  }

  return mount.upper;
}

async function grantViewToUser({ mount, user }: GrantViewToUserInput): Promise<void> {
  if (!user.doesHandCopy) {
    return;
  }

  const written = readWritten(mount);
  const entries = await readdir(written, { recursive: true, withFileTypes: true });
  const paths = [written, ...entries.map((entry) => join(entry.parentPath, entry.name))];

  const chowning = Effect.forEach(paths, (path) => Effect.promise(async () => await lchown(path, user.uid, user.gid)), {
    concurrency: CHOWN_CONCURRENCY,
    discard: true,
  });

  await Effect.runPromise(chowning);
}

function buildEnvArguments(plan: CommandPlan): readonly string[] {
  const base = buildBaseEnv({ filesList: plan.filesList, home: SCRATCH_DIRECTORY, path: '', temporaryFolder: SCRATCH_DIRECTORY });
  // The image keeps its own `PATH`, because its toolchains live there.
  const kept = Object.entries(base).filter(([key]) => key !== 'PATH');
  const merged = [...kept, ...Object.entries(plan.env)];

  return merged.flatMap(([key, value]) => ['--env', `${key}=${value}`]);
}

function buildLimitArguments(plan: CommandPlan): readonly string[] {
  const memory = String(plan.limits.memoryBytes);
  const nofile = `nofile=${String(MAX_OPEN_FILES)}`;
  const commandArguments = ['--memory', memory, '--memory-swap', memory, '--pids-limit', String(MAX_PROCESSES), '--ulimit', nofile];

  if (plan.limits.cpuSeconds !== undefined) {
    const cpu = String(plan.limits.cpuSeconds);
    const cpuLimit = `cpu=${cpu}:${cpu}`;

    commandArguments.push('--ulimit', cpuLimit);
  }

  return commandArguments;
}

function buildFilesListArguments(plan: CommandPlan): readonly string[] {
  const commandArguments = Option.map(plan.filesList, (list) => ['--volume', `${list}:${join(SCRATCH_DIRECTORY, FILES_LIST)}:ro`]);

  return Option.getOrElse(commandArguments, () => []);
}

async function buildUserArguments(plan: CommandPlan): Promise<readonly string[]> {
  const user = await readContainerUser({ project: plan.projectRoot });

  await grantViewToUser({ mount: plan.view, user });

  return ['--user', `${String(user.uid)}:${String(user.gid)}`];
}

/**
 * Build a `docker run` command with networking disabled, a read-only image, a private `/tmp` with the list of governed
 * files read-only in it, and the view mounted at the project's own path.
 */
export async function buildContainerCommand(plan: CommandPlan): Promise<SandboxCommand> {
  if (Option.isNone(plan.settings.image)) {
    throw new SandboxUnavailable({ message: 'TENET_SANDBOX=container needs an image name in TENET_SANDBOX_IMAGE' });
  }

  const name = `tenet-${randomUUID()}`;
  const viewDirectory = dirname(plan.scratch);
  const label = `tenet.view=${basename(viewDirectory)}`;
  const isolation = ['run', '--rm', '--init', '--name', name, '--label', label, '--network', 'none', '--read-only', ...HARDENING];
  const scratch = ['--tmpfs', `${SCRATCH_DIRECTORY}:rw,exec,size=${SCRATCH_SIZE}`, ...buildFilesListArguments(plan)];
  const project = [...buildVolumeArguments({ mount: plan.view, project: plan.projectRoot }), '--workdir', join(plan.projectRoot, plan.cwd)];
  const limits = [...(await buildUserArguments(plan)), ...buildLimitArguments(plan), ...buildEnvArguments(plan)];

  return {
    commandArguments: [...isolation, ...scratch, ...project, ...limits, plan.settings.image.value, ...plan.argv],
    env: plan.settings.docker,
    file: DOCKER,
    hasStatusFd: false,
    stop: [DOCKER, 'rm', '--force', name],
  };
}
