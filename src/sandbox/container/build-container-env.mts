/** Builds `--env` arguments for both one-shot `docker run` and warm `docker exec` commands. */
import type { Option } from 'effect';
import { buildBaseEnv } from '../build-base-env.mts';
import { SCRATCH_DIRECTORY } from './constants.mts';

/** Input of `buildContainerEnvArguments`. */
type BuildContainerEnvArgumentsInput = Readonly<{ env: Readonly<Record<string, string>>; filesList: Option.Option<string> }>;

/** Builds `--env` arguments for Docker, keeping the container image's own `PATH`. */
export function buildContainerEnvArguments({ env, filesList }: BuildContainerEnvArgumentsInput): readonly string[] {
  const base = buildBaseEnv({ filesList, home: SCRATCH_DIRECTORY, path: '', temporaryFolder: SCRATCH_DIRECTORY });
  // The image keeps its own `PATH`, because its toolchains live there.
  const kept = Object.entries(base).filter(([key]) => key !== 'PATH');
  const merged = [...kept, ...Object.entries(env)];

  return merged.flatMap(([key, value]) => ['--env', `${key}=${value}`]);
}
