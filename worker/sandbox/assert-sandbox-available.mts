import { access } from 'node:fs/promises';
import { Option, Result } from 'effect';
import { settle } from '../cases/index.mts';
import { explainPreflight, INSTALL_BWRAP } from './explain-preflight.mts';
import type { ViewKind } from './overlay/index.mts';
import { SandboxUnavailable } from './sandbox-error.mts';
import { type Backend, readSandboxSettings } from './settings.mts';
import { decideViewKind } from './view/index.mts';

/** What the preflight found: the backend that isolates commands, and the kind of view this machine allows. */
type SandboxReady = Readonly<{ backend: Backend; view: ViewKind }>;

async function hasFile(path: string): Promise<boolean> {
  async function readAccess(): Promise<void> {
    await access(path);
  }

  const found = await settle({ run: readAccess });

  return Result.isSuccess(found);
}

async function assertLinuxTools(): Promise<void> {
  const hasBwrap = await hasFile('/usr/bin/bwrap');
  const hasPrlimit = await hasFile('/usr/bin/prlimit');

  if (!hasBwrap || !hasPrlimit) {
    const message = `every check runs in a sandbox: ${INSTALL_BWRAP}`;

    throw new SandboxUnavailable({ message });
  }
}

async function assertTools(backend: Backend): Promise<void> {
  if (backend === 'linux') {
    await assertLinuxTools();
  }

  const hasSandboxExec = await hasFile('/usr/bin/sandbox-exec');

  if (backend === 'macos' && !hasSandboxExec) {
    throw new SandboxUnavailable({ message: 'every check runs in a sandbox, and /usr/bin/sandbox-exec is missing' });
  }
}

/**
 * Prove that this machine isolates a command, before any model request, and decide which kind of view it allows: an
 * overlay where the kernel or the Docker daemon mounts one, and a copy otherwise. Throws `SandboxUnavailable` saying
 * what to install.
 */
export async function assertSandboxAvailable(): Promise<SandboxReady> {
  const settings = readSandboxSettings();
  const { backend } = settings;

  if (backend === 'container' && Option.isNone(settings.image)) {
    throw new SandboxUnavailable({ message: 'TENET_SANDBOX=container needs an image name in TENET_SANDBOX_IMAGE' });
  }

  await assertTools(backend);

  const decided = await decideViewKind({ settings });

  if (Result.isFailure(decided)) {
    const message = explainPreflight({ backend, result: decided.failure });

    throw new SandboxUnavailable({ message });
  }

  return { backend, view: decided.success };
}
