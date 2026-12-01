import type { Isolated } from '../protocol/index.mts';
import type { Backend } from './settings.mts';

/** What to install for the Linux backend. */
export const INSTALL_BWRAP = 'install bubblewrap 0.7 or later and util-linux prlimit (for example `apt install bubblewrap util-linux`)';

/** Input of a preflight explanation. */
type ExplainPreflightInput = Readonly<{ backend: Backend; result: Isolated }>;

function explainLinuxFailure(output: string): string {
  if (output.includes('Unknown option')) {
    return `bubblewrap is too old: ${INSTALL_BWRAP}`;
  }

  if (output.includes('uid map') || output.includes('namespace') || output.includes('Operation not permitted')) {
    return 'bubblewrap cannot create user namespaces here; allow unprivileged user namespaces (on Ubuntu, give bwrap an AppArmor profile) or set TENET_SANDBOX=container';
  }

  return `the bubblewrap sandbox did not isolate a test command: ${output.trim()}`;
}

/** Say what to install or set when the preflight command did not run as expected. */
export function explainPreflight({ backend, result }: ExplainPreflightInput): string {
  if (backend === 'linux') {
    return explainLinuxFailure(result.output);
  }

  if (backend === 'macos' && result.output.includes('Operation not permitted')) {
    return 'sandbox-exec cannot run inside another macOS sandbox; run Tenet outside it or set TENET_SANDBOX=container';
  }

  if (backend === 'container') {
    return `docker could not run the image in TENET_SANDBOX_IMAGE with networking disabled; install Docker and pull the image: ${result.output.trim()}`;
  }

  return `the sandbox did not run a test command: ${result.output.trim()}`;
}
