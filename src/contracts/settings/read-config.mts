/** Reading `tenet.toml` from a project root. */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Result } from 'effect';
import { settle } from '../../cases/index.mts';
import { buildIoProblem, type ContractProblem, isNotFoundError } from '../vocabulary/index.mts';
import { CONFIG_FILE } from './constants.mts';
import { createEmptyConfig } from './create-empty-config.mts';
import { parseConfig } from './parse-config.mts';
import type { Config } from './types.mts';

/** Input of `readConfig`. */
type ReadConfigInput = Readonly<{ root: string }>;

/** Reads `tenet.toml` at `root`. A missing file resolves to the empty configuration. */
export async function readConfig({ root }: ReadConfigInput): Promise<Result.Result<Config, ContractProblem>> {
  const disk = join(root, CONFIG_FILE);

  async function readText(): Promise<string> {
    return await readFile(disk, 'utf-8');
  }

  const settled = await settle({ run: readText });

  if (Result.isSuccess(settled)) {
    return parseConfig({ text: settled.success });
  }

  if (isNotFoundError({ error: settled.failure })) {
    const empty = createEmptyConfig();

    return Result.succeed(empty);
  }

  const problem = buildIoProblem({ error: settled.failure, path: CONFIG_FILE });

  return Result.fail(problem);
}
