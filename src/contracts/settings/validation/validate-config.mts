/** Validating a parsed `tenet.toml` value into a `Config`. */
import { Option, Result } from 'effect';
import type { ContractProblem } from '../../vocabulary/index.mts';
import type { TomlIndex } from '../scan-toml-lines.mts';
import type { Config, PackConfig } from '../types.mts';
import { buildConfigProblem } from './build-config-problem.mts';
import { parseBudget } from './parse-budget.mts';
import { parseExemptions } from './parse-exemptions.mts';
import { parseFixed } from './parse-fixed.mts';
import { parseModels } from './parse-models.mts';
import { parsePack } from './parse-pack.mts';

/** Input of `validateConfig`. */
type ValidateConfigInput = Readonly<{ index: TomlIndex; root: Readonly<Record<string, unknown>> }>;

type FindTopKeyLineInput = Readonly<{ index: TomlIndex; key: string }>;

const TOP_LEVEL_KEYS: ReadonlySet<string> = new Set(['budget', 'exempt', 'fixed', 'models', 'pack']);

function findTopKeyLine({ index, key }: FindTopKeyLineInput): number {
  const table = index.tables.get(key);

  if (table !== undefined) {
    return table.headerLine;
  }

  const arrayEntry = index.arrays.get(key)?.[0];

  if (arrayEntry !== undefined) {
    return arrayEntry.headerLine;
  }

  return index.rootKeys.get(key) ?? 1;
}

function checkTopLevelKeys({ index, root }: ValidateConfigInput): Result.Result<void, ContractProblem> {
  for (const key of Object.keys(root)) {
    if (!TOP_LEVEL_KEYS.has(key)) {
      const line = findTopKeyLine({ index, key });
      const problem = buildConfigProblem({ line, message: `unknown field \`${key}\`` });

      return Result.fail(problem);
    }
  }

  return Result.void;
}

/** Validates a parsed TOML root table into a `Config`, reporting the exact line of any unknown key or bad value. */
export function validateConfig({ index, root }: ValidateConfigInput): Result.Result<Config, ContractProblem> {
  return Result.gen(function* () {
    yield* checkTopLevelKeys({ index, root });

    const budget = yield* parseBudget({ index, value: root['budget'] });
    const models = yield* parseModels({ index, value: root['models'] });
    const fixed = yield* parseFixed({ index, value: root['fixed'] });
    const packTable = yield* parsePack({ index, value: root['pack'] });

    const exemptions = yield* parseExemptions({
      index,
      packRaw: packTable.packRaw,
      rawExempt: root['exempt'],
    });

    const pack = Option.map(packTable.packRaw, (): PackConfig => ({
      exempt: exemptions.packExempt,
      uses: packTable.uses,
    }));

    return { budget, exempt: exemptions.exempt, fixed, models, pack };
  });
}
