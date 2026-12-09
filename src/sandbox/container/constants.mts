/** Shared Docker constants and warm-container types for the container sandbox backend. */
import { posix } from 'node:path';
import type { Option } from 'effect';
import type { ViewTracker } from '../../cases/index.mts';
import { MAX_OPEN_FILES, MAX_PROCESSES, type ResolvedLimits, SCRATCH_BYTES } from '../limits.mts';
import type { ViewMount } from '../overlay/index.mts';
import type { SandboxSettings } from '../settings.mts';
import type { PinnedDeps } from './list-pinned-deps.mts';
import type { ContainerUser } from './read-container-user.mts';

export { NO_PINNED_DEPS, type PinnedDeps } from './list-pinned-deps.mts';

/** The Docker command line tool, found on `PATH`. */
export const DOCKER = 'docker';

/** The temporary folder path inside every sandbox container. */
export const SCRATCH_DIRECTORY = '/tmp';

/** The byte size string for tmpfs scratch mounts. */
export const SCRATCH_SIZE = String(SCRATCH_BYTES);

/** No capabilities, and no way to gain privileges through a set-user-id file. */
export const HARDENING = ['--cap-drop=ALL', '--security-opt=no-new-privileges'] as const;

/** Mountpoint name inside `/tmp` where a warm slot exposes its read-only governed-files directory. */
export const FILES_MOUNT_NAME = '.tenet-files';

/** Container path of a warm slot's read-only governed-files directory. */
export const FILES_MOUNT_TARGET = posix.join(SCRATCH_DIRECTORY, FILES_MOUNT_NAME);

/** Container path of a warm slot's persistent, content-addressed Go build cache. */
export const GO_CACHE_MOUNT_TARGET = '/var/tmp/tenet-go-cache';

/** Timeout for `docker run --detach` or `docker rm --force` management calls. */
export const DOCKER_CONTROL_TIMEOUT_MS = 30_000;

/** Parallelism when moving top-level entries or clearing slot directories on the host. */
export const HOST_FS_CONCURRENCY = 16;

/** Re-exported container limits used by limit flag builders. */
export const CONTAINER_LIMITS = { maxOpenFiles: MAX_OPEN_FILES, maxProcesses: MAX_PROCESSES } as const;

/** A copy-backed view mount. */
export type CopyViewMount = Extract<ViewMount, { readonly kind: 'copy' }>;

/** A running warm container slot bound to private host folders for its project view, `/tmp`, and governed-files dir. */
export type WarmSlot = Readonly<{
  directory: string;
  disposeDirectory: () => Promise<void>;
  dockerEnv: Readonly<Record<string, string>>;
  filesDir: string;
  goCacheDir: string;
  key: string;
  name: string;
  nodeCacheDir: string;
  pinnedDirs: ReadonlySet<string>;
  projectDir: string;
  tmpDir: string;
  trashDir: string;
  user: ContainerUser;
}>;

/** Input of `WarmContainerPool.acquire`. */
export type AcquireWarmSlotInput = Readonly<{
  limits: ResolvedLimits;
  pinnedDeps: PinnedDeps;
  projectRoot: string;
  settings: SandboxSettings;
  tracker: ViewTracker;
}>;

/** Input of `WarmContainerPool.release`. */
export type ReleaseWarmSlotInput = Readonly<{ isReusable: boolean; slot: WarmSlot }>;

/** Pool of exclusive warm container slots owned by a sandbox job. */
export type WarmContainerPool = Readonly<{
  acquire: (input: AcquireWarmSlotInput) => Promise<Option.Option<WarmSlot>>;
  close: () => Promise<void>;
  release: (input: ReleaseWarmSlotInput) => Promise<void>;
}>;
