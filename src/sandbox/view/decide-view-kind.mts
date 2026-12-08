import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Effect, Result } from 'effect';
import { createViewTracker, DEFAULT_STATE_DIRECTORY } from '../../cases/index.mts';
import type { Isolated } from '../../protocol/index.mts';
import type { ViewKind } from '../overlay/index.mts';
import type { SandboxSettings } from '../settings.mts';
import { runWithView } from './run-with-view.mts';

const PROBE_WALL_MS = 60_000;

/**
 * On Linux the probe also proves the network is gone: in a new network namespace `/proc/net/dev` lists two header
 * lines and the loopback device. Every probe proves that the view hides the project's `.git`.
 */
const LINUX_PROBE = ['/bin/sh', '-c', 'test "$(wc -l < /proc/net/dev)" -le 3 && test ! -e .git'] as const;
const PLAIN_PROBE = ['/bin/sh', '-c', 'test ! -e .git'] as const;

/** Input of `decideViewKind`: the sandbox settings of the machine. */
type DecideViewKindInput = Readonly<{ settings: SandboxSettings }>;

type RunProbeInput = DecideViewKindInput & Readonly<{ kind: ViewKind; root: string }>;

function readProbe(settings: SandboxSettings): readonly string[] {
  if (settings.backend === 'linux') {
    return LINUX_PROBE;
  }

  return PLAIN_PROBE;
}

async function runProbe({ kind, root, settings }: RunProbeInput): Promise<Isolated> {
  const argv = readProbe(settings);
  const input = { argv, cwd: '', limits: { wallMs: PROBE_WALL_MS }, root };
  const { signal } = new AbortController();
  const tracker = createViewTracker();

  return await runWithView({ input, kind, settings, signal, stateDirectory: DEFAULT_STATE_DIRECTORY, tracker });
}

function hasPassed(result: Isolated): boolean {
  return result.ended === 'exit' && result.exit === 0;
}

/** Input of `probeKinds`: the probe's project root and the settings. */
type ProbeKindsInput = Readonly<{ root: string; settings: SandboxSettings }>;

async function probeKinds({ root, settings }: ProbeKindsInput): Promise<Result.Result<ViewKind, Isolated>> {
  if (settings.backend !== 'macos') {
    const overlaid = await runProbe({ kind: 'overlay', root, settings });

    if (hasPassed(overlaid)) {
      return Result.succeed('overlay');
    }
  }

  const copied = await runProbe({ kind: 'copy', root, settings });

  if (hasPassed(copied)) {
    return Result.succeed('copy');
  }

  return Result.fail(copied);
}

/**
 * Decide which kind of view this machine allows, by running a probe command in the sandbox: an overlay where the
 * kernel, or for the container backend the Docker daemon, mounts one, and a copy otherwise. macOS always copies. When
 * neither runs, the failed probe's result says why.
 */
export async function decideViewKind({ settings }: DecideViewKindInput): Promise<Result.Result<ViewKind, Isolated>> {
  const temp = tmpdir();
  const prefix = join(temp, 'tenet-preflight-');
  const root = await mkdtemp(prefix);
  const git = join(root, '.git');

  await mkdir(git);

  const probing = Effect.promise(async () => await probeKinds({ root, settings }));
  const cleanup = Effect.promise(async () => await rm(root, { force: true, recursive: true }));

  const ensured = Effect.ensuring(probing, cleanup);

  return await Effect.runPromise(ensured);
}
