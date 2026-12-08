/** Runs short-lived Docker control commands (`docker run --detach`, `docker rm --force`) with a bounded timeout. */
import { execFile } from 'node:child_process';
import { Effect } from 'effect';
import { SandboxUnavailable } from '../sandbox-error.mts';
import { DOCKER, DOCKER_CONTROL_TIMEOUT_MS } from './constants.mts';

type ReadErrorMessageInput = Readonly<{ error: Error; stderr: string }>;

function readErrorMessage({ error, stderr }: ReadErrorMessageInput): string {
  const detail = stderr.trim();

  if (detail.length > 0) {
    return detail;
  }

  return error.message;
}

/** Input of `runDockerControl`. */
type RunDockerControlInput = Readonly<{ commandArguments: readonly string[]; dockerEnv: Readonly<Record<string, string>> }>;

/** Executes a Docker CLI control subcommand and rejects with `SandboxUnavailable` on error. */
export async function runDockerControl({ commandArguments, dockerEnv }: RunDockerControlInput): Promise<void> {
  const ran = Effect.callback<true, Error>((resume) => {
    // oxlint-disable-next-line max-params -- Node fixes execFile's callback signature.
    execFile(DOCKER, commandArguments, { env: dockerEnv, timeout: DOCKER_CONTROL_TIMEOUT_MS }, (error, _stdout, stderr) => {
      if (error !== null) {
        const message = readErrorMessage({ error, stderr });
        const failed = new SandboxUnavailable({ message });
        const rejected = Effect.fail(failed);

        resume(rejected);

        return;
      }

      const ok = Effect.succeed(true as const);

      resume(ok);
    });
  });

  await Effect.runPromise(ran);
}
