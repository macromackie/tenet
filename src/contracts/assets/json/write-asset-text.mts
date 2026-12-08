/** Writing a UTF-8 text file under a contract's `assets/` folder, creating parent directories. */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { Result } from 'effect';
import { settle } from '../../../cases/index.mts';
import { buildIoProblem, type ContractProblem } from '../../vocabulary/index.mts';
import type { AssetFile } from '../types.mts';

/** Input of `writeAssetText`. */
type WriteAssetTextInput = Readonly<{ file: AssetFile; text: string }>;

/** Writes `text` to `file.disk`, creating parent directories as needed. */
export async function writeAssetText({
  file,
  text,
}: WriteAssetTextInput): Promise<Result.Result<void, ContractProblem>> {
  async function save(): Promise<void> {
    const parent = dirname(file.disk);

    await mkdir(parent, { recursive: true });
    await writeFile(file.disk, text, 'utf-8');
  }

  const settled = await settle({ run: save });

  if (Result.isFailure(settled)) {
    const problem = buildIoProblem({ error: settled.failure, path: file.shown });

    return Result.fail(problem);
  }

  return Result.void;
}
