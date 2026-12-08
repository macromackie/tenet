/** Reading an optional UTF-8 text file, returning `Option.none()` when the file does not exist. */
import { readFile } from 'node:fs/promises';
import { Option, Result } from 'effect';
import { settle } from '../../cases/index.mts';
import { buildIoProblem } from './build-io-problem.mts';
import { isNotFoundError } from './is-not-found-error.mts';
import type { ContractProblem } from './problem.mts';

/** Input of `readOptionalText`. */
type ReadOptionalTextInput = Readonly<{ disk: string; path: string }>;

/** Reads UTF-8 text from `disk`, returning `Option.none()` on `ENOENT` or a located `ContractProblem` on I/O errors. */
export async function readOptionalText({
  disk,
  path,
}: ReadOptionalTextInput): Promise<Result.Result<Option.Option<string>, ContractProblem>> {
  async function readUtf8(): Promise<string> {
    return await readFile(disk, 'utf-8');
  }

  const settled = await settle({ run: readUtf8 });

  if (Result.isSuccess(settled)) {
    const present = Option.some(settled.success);

    return Result.succeed(present);
  }

  if (isNotFoundError({ error: settled.failure })) {
    const absent = Option.none<string>();

    return Result.succeed(absent);
  }

  const problem = buildIoProblem({ error: settled.failure, path });

  return Result.fail(problem);
}
