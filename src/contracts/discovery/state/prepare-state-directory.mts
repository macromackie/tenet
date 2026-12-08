/** Creating the local state directory with an ignore-all `.gitignore` if absent. */
import type { Stats } from 'node:fs';
import { lstat, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Result } from 'effect';
import { settle } from '../../../cases/index.mts';
import { buildIoProblem, type ContractProblem } from '../../vocabulary/index.mts';
import type { StateDirectory } from '../types.mts';

/** Input of `prepareStateDirectory`. */
type PrepareStateDirectoryInput = Readonly<{ state: StateDirectory }>;

type IgnorePathInput = Readonly<{ ignorePath: string }>;
type EnsureIgnoreInput = Readonly<{ ignorePath: string; statePath: string }>;

const IGNORE_ALL = '*\n';

async function hasGitignore({ ignorePath }: IgnorePathInput): Promise<boolean> {
  async function inspect(): Promise<Stats> {
    return await lstat(ignorePath);
  }

  const settled = await settle({ run: inspect });

  return Result.isSuccess(settled);
}

async function ensureGitignore({
  ignorePath,
  statePath,
}: EnsureIgnoreInput): Promise<Result.Result<void, ContractProblem>> {
  if (await hasGitignore({ ignorePath })) {
    return Result.void;
  }

  async function saveIgnore(): Promise<void> {
    await writeFile(ignorePath, IGNORE_ALL, 'utf-8');
  }

  const written = await settle({ run: saveIgnore });

  if (Result.isFailure(written)) {
    const problem = buildIoProblem({ error: written.failure, path: statePath });

    return Result.fail(problem);
  }

  return Result.void;
}

/**
 * Ensures the state directory exists and contains a `.gitignore` hiding everything inside it.
 * Leaves an existing `.gitignore` unchanged.
 */
export async function prepareStateDirectory({
  state,
}: PrepareStateDirectoryInput): Promise<Result.Result<void, ContractProblem>> {
  async function createFolder(): Promise<void> {
    await mkdir(state.path, { recursive: true });
  }

  const created = await settle({ run: createFolder });

  if (Result.isFailure(created)) {
    const problem = buildIoProblem({ error: created.failure, path: state.path });

    return Result.fail(problem);
  }

  const ignorePath = join(state.path, '.gitignore');

  return await ensureGitignore({ ignorePath, statePath: state.path });
}
