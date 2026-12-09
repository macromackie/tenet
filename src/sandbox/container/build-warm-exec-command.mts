/** Builds the `docker exec` command to execute one sandboxed command inside a staged warm container slot. */
import { join } from 'node:path';
import { Option } from 'effect';
import type { SandboxCommand } from '../command.mts';
import { buildContainerEnvArguments } from './build-container-env.mts';
import { DOCKER, GO_CACHE_MOUNT_TARGET, type WarmSlot } from './constants.mts';

type MergeFilesEnvInput = Readonly<{ env: Readonly<Record<string, string>>; filesPathInContainer: Option.Option<string> }>;

function mergeFilesEnv({ env, filesPathInContainer }: MergeFilesEnvInput): Readonly<Record<string, string>> {
  const withCache = { GOCACHE: GO_CACHE_MOUNT_TARGET, ...env };

  if (Option.isNone(filesPathInContainer)) {
    return withCache;
  }

  return { ...withCache, TENET_FILES: filesPathInContainer.value };
}

/** Input of `buildWarmExecCommand`. */
type BuildWarmExecCommandInput = Readonly<{
  argv: readonly string[];
  cwd: string;
  env: Readonly<Record<string, string>>;
  filesPathInContainer: Option.Option<string>;
  projectRoot: string;
  slot: WarmSlot;
}>;

/** Builds the `docker exec` command for an already-staged warm container slot. */
export function buildWarmExecCommand({ argv, cwd, env, filesPathInContainer, projectRoot, slot }: BuildWarmExecCommandInput): SandboxCommand {
  const workdir = join(projectRoot, cwd);
  const userFlag = `${String(slot.user.uid)}:${String(slot.user.gid)}`;
  const extraEnv = mergeFilesEnv({ env, filesPathInContainer });
  const noFiles = Option.none<string>();
  const envArguments = buildContainerEnvArguments({ env: extraEnv, filesList: noFiles });

  return {
    commandArguments: ['exec', '--workdir', workdir, '--user', userFlag, ...envArguments, slot.name, ...argv],
    env: slot.dockerEnv,
    file: DOCKER,
    hasStatusFd: false,
    stop: [DOCKER, 'rm', '--force', slot.name],
  };
}
