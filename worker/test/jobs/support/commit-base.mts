/** Making a test project a git repository with one commit, the base of a diff. */
import { execFile } from 'node:child_process';
import { Effect } from 'effect';

/** Input of `commitBase`. */
export type CommitBaseInput = { readonly root: string };

/** Input of `runGit`. */
type RunGitInput = { readonly commandArguments: readonly string[]; readonly root: string };

/** Runs git in the project and resolves with its standard output. A failure fails the test. */
async function runGit({ commandArguments, root }: RunGitInput): Promise<string> {
  const argv = ['-C', root, '-c', 'user.name=test', '-c', 'user.email=test@example.com', ...commandArguments];

  const running = Effect.callback<string, Error>((resume) => {
    // oxlint-disable-next-line max-params -- Node fixes the callback's three parameters.
    execFile('git', argv, { encoding: 'utf-8' }, (error, stdout) => {
      if (error !== null) {
        const failed = Effect.fail(error);

        resume(failed);

        return;
      }

      const succeeded = Effect.succeed(stdout);

      resume(succeeded);
    });
  });

  return await Effect.runPromise(running);
}

/** Commits every file of the project and returns the commit. */
export async function commitBase({ root }: CommitBaseInput): Promise<string> {
  await runGit({ commandArguments: ['init', '-q'], root });
  await runGit({ commandArguments: ['add', '-A'], root });
  await runGit({ commandArguments: ['commit', '-q', '-m', 'base'], root });

  const head = await runGit({ commandArguments: ['rev-parse', 'HEAD'], root });

  return head.trim();
}
