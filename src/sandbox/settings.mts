import { homedir } from 'node:os';
import { env, platform } from 'node:process';
import { Option } from 'effect';

/** Where commands run: bubblewrap on Linux, Seatbelt on macOS, or a Docker container. */
export type Backend = 'container' | 'linux' | 'macos' | 'unsupported';

/** Everything the sandbox reads from the environment of the worker, read in this one place. */
export type SandboxSettings = Readonly<{
  backend: Backend;
  docker: Readonly<Record<string, string>>;
  home: string;
  image: Option.Option<string>;
  path: string;
}>;

const CONTAINER = 'container';
const FALLBACK_PATH = '/usr/local/bin:/usr/bin:/bin';
const DOCKER_KEYS = ['DOCKER_CONFIG', 'DOCKER_CONTEXT', 'DOCKER_HOST', 'HOME', 'PATH'] as const;

function readBackend(): Backend {
  if (env['TENET_SANDBOX'] === CONTAINER) {
    return 'container';
  }

  if (platform === 'linux') {
    return 'linux';
  }

  if (platform === 'darwin') {
    return 'macos';
  }

  return 'unsupported';
}

function readNonEmpty(value: string | undefined): Option.Option<string> {
  if (value === undefined || value.length === 0) {
    return Option.none();
  }

  return Option.some(value);
}

function readDockerEnv(): Readonly<Record<string, string>> {
  const picked = DOCKER_KEYS.flatMap((key) => {
    const value = env[key];

    if (value === undefined) {
      return [];
    }

    return [[key, value] as const];
  });

  // ast-grep-ignore: object-from-entries-typescript -- child_process.spawn takes the environment as a plain object.
  return Object.fromEntries(picked);
}

/** Read the sandbox settings: `TENET_SANDBOX`, `TENET_SANDBOX_IMAGE`, `PATH` and the home folder. */
export function readSandboxSettings(): SandboxSettings {
  const image = readNonEmpty(env['TENET_SANDBOX_IMAGE']);

  return {
    backend: readBackend(),
    docker: readDockerEnv(),
    home: homedir(),
    image,
    path: env['PATH'] ?? FALLBACK_PATH,
  };
}
