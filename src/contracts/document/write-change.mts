/** Applying a `ContractChange` to a contract folder's `CONTRACT.md` on disk. */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Result } from 'effect';
import { settle } from '../../cases/index.mts';
import {
  buildIoProblem,
  type ContractChange,
  type ContractProblem,
  readOptionalText,
} from '../vocabulary/index.mts';
import { applyContractChange } from './apply-change.mts';
import { CONTRACT_FILE } from './constants.mts';

/** Input of `writeContractChange`. */
type WriteContractChangeInput = Readonly<{
  change: ContractChange;
  directory: string;
  root: string;
}>;

type SaveDocumentInput = Readonly<{ disk: string; edited: string; path: string }>;

async function saveDocument({ disk, edited, path }: SaveDocumentInput): Promise<Result.Result<string, ContractProblem>> {
  async function writeText(): Promise<void> {
    const parent = dirname(disk);

    await mkdir(parent, { recursive: true });
    await writeFile(disk, edited, 'utf-8');
  }

  const settled = await settle({ run: writeText });

  if (Result.isFailure(settled)) {
    const problem = buildIoProblem({ error: settled.failure, path });

    return Result.fail(problem);
  }

  return Result.succeed(edited);
}

/** Applies `change` to `<directory>/CONTRACT.md` under `root` and writes it to disk, returning the updated text. */
export async function writeContractChange({
  change,
  directory,
  root,
}: WriteContractChangeInput): Promise<Result.Result<string, ContractProblem>> {
  const path = `${directory}/${CONTRACT_FILE}`;
  const disk = join(root, path);
  const current = await readOptionalText({ disk, path });

  if (Result.isFailure(current)) {
    return Result.fail(current.failure);
  }

  const edited = applyContractChange({ change, path, text: current.success });

  if (Result.isFailure(edited)) {
    return Result.fail(edited.failure);
  }

  return await saveDocument({ disk, edited: edited.success, path });
}
