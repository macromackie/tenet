/** The diff a keeper is given: its governed files against the base, read with git. */
import { execFile } from 'node:child_process';
import { Effect, Option } from 'effect';
import type { ReadDiff, ReadDiffInput } from './types.mts';

/** The largest diff read, in bytes. A larger one is not given, and the keeper reads the files instead. */
const MAX_DIFF_BYTES = 4_194_304;

/** Input of `buildReadDiff`. `base` is the commit to compare with, or none. */
type BuildReadDiffInput = { readonly base: Option.Option<string>; readonly root: string };

/** Input of `runGitDiff`. */
type RunGitDiffInput = { readonly base: string; readonly paths: readonly string[]; readonly root: string };

/** Runs `git diff` on some paths. None when git fails, for example when the base is not in the clone. */
async function runGitDiff({ base, paths, root }: RunGitDiffInput): Promise<Option.Option<string>> {
  const argv = ['-C', root, 'diff', '--no-color', '--no-ext-diff', '--no-textconv', base, '--', ...paths];

  const diffed = Effect.callback<Option.Option<string>>((resume) => {
    // oxlint-disable-next-line max-params -- Node fixes the callback's three parameters.
    execFile('git', argv, { encoding: 'utf-8', maxBuffer: MAX_DIFF_BYTES }, (error, stdout) => {
      const text = Option.liftPredicate(stdout, () => error === null);
      const succeeded = Effect.succeed(text);

      resume(succeeded);
    });
  });

  return await Effect.runPromise(diffed);
}

/**
 * Builds the `ReadDiff` of a job. With no base there is no diff. A contract with no governed file has an empty diff.
 * Git only compares files here, with external diff and text conversion off, so no project code runs.
 */
export function buildReadDiff({ base, root }: BuildReadDiffInput): ReadDiff {
  return async function readDiff({ contract }: ReadDiffInput): Promise<Option.Option<string>> {
    if (Option.isNone(base)) {
      return Option.none();
    }

    if (contract.governed.length === 0) {
      return Option.some('');
    }

    return await runGitDiff({ base: base.value, paths: contract.governed, root });
  };
}
