/** Running deterministic offline git commands in temporary test repositories. */
import { execFile } from 'node:child_process';
import { env } from 'node:process';
import { Effect } from 'effect';

/** Input of `runGitStep`. */
type RunGitStepInput = Readonly<{
  args: readonly string[];
  root: string;
}>;

/** Runs `git` with deterministic author/committer identity in `root`, returning trimmed stdout. */
export async function runGitStep({ args, root }: RunGitStepInput): Promise<string> {
  const gitEnv: NodeJS.ProcessEnv = {
    ...env,
    GIT_AUTHOR_DATE: '2026-04-17T00:00:00Z',
    GIT_AUTHOR_EMAIL: 'alex@example.com',
    GIT_AUTHOR_NAME: 'Alex',
    GIT_COMMITTER_DATE: '2026-04-17T00:00:00Z',
    GIT_COMMITTER_EMAIL: 'alex@example.com',
    GIT_COMMITTER_NAME: 'Alex',
    GIT_CONFIG_NOSYSTEM: '1',
  };

  const running = Effect.callback<string, Error>((resume) => {
    // oxlint-disable-next-line max-params -- node:child_process.execFile callback takes (error, stdout, stderr).
    execFile('git', [...args], { cwd: root, env: gitEnv }, (error, stdout) => {
      if (error !== null) {
        const failed = Effect.fail(error);

        resume(failed);

        return;
      }

      const trimmed = stdout.trim();
      const succeeded = Effect.succeed(trimmed);

      resume(succeeded);
    });
  });

  return await Effect.runPromise(running);
}
