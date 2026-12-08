/** Hashing a set of project files relative to a root directory. */
import { join } from 'node:path';
import { Effect, Option, Result } from 'effect';
import { hashSet } from '../../cases/index.mts';
import { hashOptionalFile } from './hash-optional-file.mts';
import type { ContractProblem } from './problem.mts';

/** Concurrency limit for hashing multiple files on disk. */
const HASH_CONCURRENCY = 16;

/** Input of `hashFiles`. */
type HashFilesInput = Readonly<{ files: readonly string[]; root: string }>;

/** Input of `hashOneProjectFile`. */
type HashOneProjectFileInput = Readonly<{ file: string; root: string }>;

/** One file path paired with its optional hash outcome. */
type FileHashOutcome = Readonly<{ file: string; hashed: Result.Result<Option.Option<string>, ContractProblem> }>;

async function hashOneProjectFile({ file, root }: HashOneProjectFileInput): Promise<FileHashOutcome> {
  const fullPath = join(root, file);
  const hashed = await hashOptionalFile({ path: fullPath });

  return { file, hashed };
}

/**
 * Hashes a set of project files relative to `root` as sorted `path NUL hash LF` lines. Missing files are omitted.
 */
export async function hashFiles({ files, root }: HashFilesInput): Promise<Result.Result<string, ContractProblem>> {
  const work = Effect.forEach(files, (file) => Effect.promise(async () => await hashOneProjectFile({ file, root })), {
    concurrency: HASH_CONCURRENCY,
  });

  const outcomes = await Effect.runPromise(work);
  const hashes = new Map<string, string>();

  for (const { file, hashed } of outcomes) {
    if (Result.isFailure(hashed)) {
      return Result.fail(hashed.failure);
    }

    if (Option.isSome(hashed.success)) {
      hashes.set(file, hashed.success.value);
    }
  }

  const digest = hashSet({ hashes });

  return Result.succeed(digest);
}
