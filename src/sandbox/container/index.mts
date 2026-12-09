/** The container backend: a check runs in Docker without network, privileges or capabilities. */
export { buildContainerCommand } from './build-container-command.mts';
export type { WarmContainerPool, WarmSlot } from './constants.mts';
export { listPinnedDeps, type PinnedDeps } from './list-pinned-deps.mts';
export { type ContainerUser, readContainerUser } from './read-container-user.mts';
export { runWithWarmPool } from './run-warm-slot.mts';
export { createWarmContainerPool } from './warm-pool.mts';
