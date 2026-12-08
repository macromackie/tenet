/** The container backend: a check runs in Docker without network, privileges or capabilities. */
export { buildContainerCommand } from './build-container-command.mts';
export { type ContainerUser, readContainerUser } from './read-container-user.mts';
