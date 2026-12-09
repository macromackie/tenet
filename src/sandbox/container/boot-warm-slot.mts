/** Boots one detached warm container slot with full sandbox hardening and registers it on `ViewTracker`. */
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { Effect } from 'effect';
import { settle, type ViewTracker } from '../../cases/index.mts';
import { buildContainerLimitArguments } from './build-container-limits.mts';
import { DOCKER, FILES_MOUNT_TARGET, GO_CACHE_MOUNT_TARGET, HARDENING, type PinnedDeps, SCRATCH_DIRECTORY, type WarmSlot } from './constants.mts';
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
  pinnedDeps: PinnedDeps;
  projectRoot: string;
  tracker: ViewTracker;
  user: ContainerUser;
}>;

type SlotFolders = Readonly<{ filesDir: string; goCacheDir: string; nodeCacheDir: string; projectDir: string; tmpDir: string; trashDir: string }>;
type PrepareSlotFoldersInput = Readonly<{ directory: string; user: ContainerUser }>;

type MakeGrantedFolderInput = Readonly<{ directory: string; name: string; user: ContainerUser }>;

async function makeGrantedFolder({ directory, name, user }: MakeGrantedFolderInput): Promise<string> {
  const folder = join(directory, name);

  await mkdir(folder);
  await grantPathToUser({ path: folder, user });

  return folder;
}

async function prepareSlotFolders({ directory, user }: PrepareSlotFoldersInput): Promise<SlotFolders> {
  const projectDir = await makeGrantedFolder({ directory, name: 'project', user });
  const tmpDir = await makeGrantedFolder({ directory, name: 'tmp', user });
  const filesDir = await makeGrantedFolder({ directory, name: 'files', user });
  const goCacheDir = await makeGrantedFolder({ directory, name: 'go-cache', user });
  const nodeCacheDir = await makeGrantedFolder({ directory, name: 'node-cache', user });
  const trashDir = join(directory, 'trash');

  await mkdir(trashDir);

  return { filesDir, goCacheDir, nodeCacheDir, projectDir, tmpDir, trashDir };
}

type BuildPinnedVolumesInput = Readonly<{ nodeCacheDir: string; pinnedDeps: PinnedDeps; projectRoot: string }>;

function buildPinnedVolumes({ nodeCacheDir, pinnedDeps, projectRoot }: BuildPinnedVolumesInput): readonly string[] {
  const volumes: string[] = [];

  for (const dir of pinnedDeps.dirs) {
    const target = join(projectRoot, dir);

    volumes.push('--volume', `${target}:${target}:ro`);
  }

  if (pinnedDeps.hasNodeCache) {
    const cacheTarget = join(projectRoot, 'node_modules', '.cache');

    volumes.push('--volume', `${nodeCacheDir}:${cacheTarget}:rw`);
  }

  return volumes;
}

type BuildBootArgumentsInput = SlotFolders & Readonly<{
  directory: string;
  image: string;
  memoryBytes: number;
  name: string;
  pinnedDeps: PinnedDeps;
  projectRoot: string;
  user: ContainerUser;
}>;

function buildBootArguments(input: BuildBootArgumentsInput): readonly string[] {
  const label = `tenet.view=${basename(input.directory)}`;
  const userFlag = `${String(input.user.uid)}:${String(input.user.gid)}`;
  const limits = buildContainerLimitArguments({ limits: { memoryBytes: input.memoryBytes } });
  const pinnedVolumes = buildPinnedVolumes({ nodeCacheDir: input.nodeCacheDir, pinnedDeps: input.pinnedDeps, projectRoot: input.projectRoot });

  return [
    'run', '--detach', '--init', '--name', input.name, '--label', label,
    '--network', 'none', '--read-only', ...HARDENING,
    '--volume', `${input.tmpDir}:${SCRATCH_DIRECTORY}:rw`,
    '--volume', `${input.filesDir}:${FILES_MOUNT_TARGET}:ro`,
    '--volume', `${input.goCacheDir}:${GO_CACHE_MOUNT_TARGET}:rw`,
    '--volume', `${input.projectDir}:${input.projectRoot}:rw`,
    ...pinnedVolumes,
    '--workdir', input.projectRoot,
    '--user', userFlag,
    ...limits,
    input.image, '/bin/sh', '-c', IDLE_SCRIPT,
  ];
}

type StartContainerInput = StartWarmSlotInput & Readonly<{ directory: string; disposeDirectory: () => Promise<void>; name: string }>;

async function startContainer(input: StartContainerInput): Promise<WarmSlot> {
  const { directory, disposeDirectory, dockerEnv, image, key, memoryBytes, name, pinnedDeps, projectRoot, tracker, user } = input;
  const folders = await prepareSlotFolders({ directory, user });
  const commandArguments = buildBootArguments({ ...folders, directory, image, memoryBytes, name, pinnedDeps, projectRoot, user });

  await tracker.setStop({ directory, stop: [DOCKER, 'rm', '--force', name] });
  await runDockerControl({ commandArguments, dockerEnv });

  const pinnedDirs = new Set(pinnedDeps.dirs);

  return { ...folders, directory, disposeDirectory, dockerEnv, key, name, pinnedDirs, user };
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
