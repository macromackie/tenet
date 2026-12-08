/** Checking that a TOML table holds only allowed keys. */
import { Option, Result } from 'effect';
import type { ContractProblem } from '../../vocabulary/index.mts';
import type { TomlSection } from '../scan-toml-lines.mts';
import { buildConfigProblem } from './build-config-problem.mts';
import type { PlainRecord } from './decode-record.mts';

/** Input of `checkTableKeys`. */
type CheckTableKeysInput = Readonly<{
  allowedKeys: ReadonlySet<string>;
  record: PlainRecord;
  section: Option.Option<TomlSection>;
}>;

/** Input of `readKeyLine`. */
type ReadKeyLineInput = Readonly<{ key: string; section: Option.Option<TomlSection> }>;

function readKeyLine({ key, section }: ReadKeyLineInput): number {
  if (Option.isNone(section)) {
    return 1;
  }

  return section.value.keys.get(key) ?? section.value.headerLine;
}

/** Verifies every key in `record` belongs to `allowedKeys`, reporting the offending key's 1-based line if not. */
export function checkTableKeys({
  allowedKeys,
  record,
  section,
}: CheckTableKeysInput): Result.Result<void, ContractProblem> {
  for (const key of Object.keys(record)) {
    if (!allowedKeys.has(key)) {
      const line = readKeyLine({ key, section });
      const problem = buildConfigProblem({ line, message: `unknown field \`${key}\`` });

      return Result.fail(problem);
    }
  }

  return Result.void;
}
