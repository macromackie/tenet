/** Boots one detached warm container slot with full sandbox hardening and registers it on `ViewTracker`. */
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { Effect } from 'effect';
import { settle, type ViewTracker } from '../../cases/index.mts';
import { buildContainerLimitArguments } from './build-container-limits.mts';
import { DOCKER, FILES_MOUNT_TARGET, HARDENING, SCRATCH_DIRECTORY, type WarmSlot } from './constants.mts';
import { grantPathToUser } from './grant-path-to-user.mts';
import type { ContainerUser } from './read-container-user.mts';
import { runDockerControl } from './run-docker-control.mts';

/** Idle loop inside a warm container that exits promptly on `SIGTERM`/`SIGINT`. */
const IDLE_SCRIPT = "trap 'exit 0' TERM INT; while :; do sleep 60 & wait $!; done";

/** Input of `startWarmSlot`. */
type StartWarmSlotInput = Readonly<{
  dockerEnv: Readonly<Record<string, string>>;
  image: string;
  key: string;
  memoryBytes: number;
  projectRoot: string;
  tracker: ViewTracker;
  user: ContainerUser;
}>;

type SlotFolders = Readonly<{ filesDir: string; projectDir: string; tmpDir: string }>;
type PrepareSlotFoldersInput = Readonly<{ directory: string; user: ContainerUser }>;

async function prepareSlotFolders({ directory, user }: PrepareSlotFoldersInput): Promise<SlotFolders> {
  const projectDir = join(directory, 'project');
  const tmpDir = join(directory, 'tmp');
  const filesDir = join(directory, 'files');

  await mkdir(projectDir);
  await mkdir(tmpDir);
  await mkdir(filesDir);
  await grantPathToUser({ path: projectDir, user });
  await grantPathToUser({ path: tmpDir, user });
  await grantPathToUser({ path: filesDir, user });

  return { filesDir, projectDir, tmpDir };
}

type BuildBootArgumentsInput = SlotFolders & Readonly<{
  directory: string;
  image: string;
  memoryBytes: number;
  name: string;
  projectRoot: string;
  user: ContainerUser;
}>;

function buildBootArguments(input: BuildBootArgumentsInput): readonly string[] {
  const label = `tenet.view=${basename(input.directory)}`;
  const userFlag = `${String(input.user.uid)}:${String(input.user.gid)}`;
  const limits = buildContainerLimitArguments({ limits: { memoryBytes: input.memoryBytes } });

  return [
    'run', '--detach', '--init', '--name', input.name, '--label', label,
    '--network', 'none', '--read-only', ...HARDENING,
    '--volume', `${input.tmpDir}:${SCRATCH_DIRECTORY}:rw`,
    '--volume', `${input.filesDir}:${FILES_MOUNT_TARGET}:ro`,
    '--volume', `${input.projectDir}:${input.projectRoot}:rw`,
    '--workdir', input.projectRoot,
    '--user', userFlag,
    ...limits,
    input.image, '/bin/sh', '-c', IDLE_SCRIPT,
  ];
}

type StartContainerInput = StartWarmSlotInput & Readonly<{ directory: string; disposeDirectory: () => Promise<void>; name: string }>;

async function startContainer(input: StartContainerInput): Promise<WarmSlot> {
  const { directory, disposeDirectory, dockerEnv, image, key, memoryBytes, name, projectRoot, tracker, user } = input;
  const { filesDir, projectDir, tmpDir } = await prepareSlotFolders({ directory, user });
  const commandArguments = buildBootArguments({ directory, filesDir, image, memoryBytes, name, projectDir, projectRoot, tmpDir, user });

  await tracker.setStop({ directory, stop: [DOCKER, 'rm', '--force', name] });
  await runDockerControl({ commandArguments, dockerEnv });

  return { directory, disposeDirectory, dockerEnv, filesDir, key, name, projectDir, tmpDir, user };
}

/** Starts one detached warm container slot and removes both container and host directory if startup fails. */
export async function startWarmSlot(input: StartWarmSlotInput): Promise<WarmSlot> {
  const folder = await input.tracker.makeDirectory();
  const name = `tenet-warm-${randomUUID()}`;

  async function removeFailedContainer(): Promise<void> {
    await runDockerControl({ commandArguments: ['rm', '--force', name], dockerEnv: input.dockerEnv });
  }

  async function cleanUpFailedBoot(): Promise<void> {
    await settle({ run: removeFailedContainer });
    await folder.dispose();
  }

  const starting = Effect.promise(async () => await startContainer({ ...input, directory: folder.directory, disposeDirectory: folder.dispose, name }));
  const guarded = Effect.onError(starting, () => Effect.promise(async () => await cleanUpFailedBoot()));

  return await Effect.runPromise(guarded);
}
