/** Removing a file under `assets/`, succeeding when it is already absent. */
import { unlink } from 'node:fs/promises';
import { Result } from 'effect';
import { settle } from '../../../cases/index.mts';
import { buildIoProblem, type ContractProblem, isNotFoundError } from '../../vocabulary/index.mts';
import type { AssetFile } from '../types.mts';

/** Input of `removeAssetFile`. */
type RemoveAssetFileInput = Readonly<{ file: AssetFile }>;

/** Removes `file.disk`. A missing file is treated as already removed. */
export async function removeAssetFile({ file }: RemoveAssetFileInput): Promise<Result.Result<void, ContractProblem>> {
  async function deleteFile(): Promise<void> {
    await unlink(file.disk);
  }

  const settled = await settle({ run: deleteFile });

  if (Result.isFailure(settled) && !isNotFoundError({ error: settled.failure })) {
    const problem = buildIoProblem({ error: settled.failure, path: file.shown });

    return Result.fail(problem);
  }

  return Result.void;
}
