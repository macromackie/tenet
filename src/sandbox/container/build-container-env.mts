/** Builds `--env` arguments for both one-shot `docker run` and warm `docker exec` commands. */
import type { Option } from 'effect';
import { buildBaseEnv } from '../build-base-env.mts';
import { SCRATCH_DIRECTORY } from './constants.mts';

/** Base keys kept from the container image rather than overwritten with `/tmp` or blank defaults. */
const IMAGE_OWNED_KEYS: ReadonlySet<string> = new Set([
  'CARGO_HOME',
  'GOCACHE',
  'GOMODCACHE',
  'GOPATH',
  'PATH',
  'RUSTUP_HOME',
]);

/** Input of `buildContainerEnvArguments`. */
type BuildContainerEnvArgumentsInput = Readonly<{ env: Readonly<Record<string, string>>; filesList: Option.Option<string> }>;

/**
 * Builds `--env` arguments for Docker, keeping the container image's own `PATH` and Go/Rust toolchain cache paths
 * (`GOPATH`, `GOMODCACHE`, `GOCACHE`, `CARGO_HOME`, `RUSTUP_HOME`). Explicit `env` values override base keys without
 * emitting duplicate `--env` flags.
 */
export function buildContainerEnvArguments({ env, filesList }: BuildContainerEnvArgumentsInput): readonly string[] {
  const base = buildBaseEnv({ filesList, home: SCRATCH_DIRECTORY, path: '', temporaryFolder: SCRATCH_DIRECTORY });
  const mergedValues = new Map<string, string>();

  for (const [key, value] of Object.entries(base)) {
    if (!IMAGE_OWNED_KEYS.has(key)) {
      mergedValues.set(key, value);
    }
  }

  for (const [key, value] of Object.entries(env)) {
    mergedValues.set(key, value);
  }

  return [...mergedValues].flatMap(([key, value]) => ['--env', `${key}=${value}`]);
}
