/** Hashing a file on disk when it exists, returning `Option.none()` when absent. */
import { readFile } from 'node:fs/promises';
import { Option, Result } from 'effect';
import { hashBytes, settle } from '../../cases/index.mts';
import { buildIoProblem } from './build-io-problem.mts';
import { isNotFoundError } from './is-not-found-error.mts';
import type { ContractProblem } from './problem.mts';

/** Input of `hashOptionalFile`. */
type HashOptionalFileInput = Readonly<{ path: string }>;

type ConvertReadFailureInput = Readonly<{ error: Error; path: string }>;

function convertReadFailure({ error, path }: ConvertReadFailureInput): Result.Result<Option.Option<string>, ContractProblem> {
  if (isNotFoundError({ error })) {
    const absent = Option.none<string>();

    return Result.succeed(absent);
  }

  const problem = buildIoProblem({ error, path });

  return Result.fail(problem);
}

/** Hashes the file at `path`, returning `Option.none()` when it does not exist. */
export async function hashOptionalFile({
  path,
}: HashOptionalFileInput): Promise<Result.Result<Option.Option<string>, ContractProblem>> {
  async function readBytes(): Promise<Buffer> {
    return await readFile(path);
  }

  const settled = await settle({ run: readBytes });

  if (Result.isFailure(settled)) {
    return convertReadFailure({ error: settled.failure, path });
  }

  const hash = hashBytes({ bytes: settled.success });
  const present = Option.some(hash);

  return Result.succeed(present);
}
