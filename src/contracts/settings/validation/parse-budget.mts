/** Validating the `[budget]` table of `tenet.toml`. */
import { Option, Result } from 'effect';
import type { ContractProblem } from '../../vocabulary/index.mts';
import type { TomlIndex, TomlSection } from '../scan-toml-lines.mts';
import type { BudgetConfig } from '../types.mts';
import { buildConfigProblem } from './build-config-problem.mts';
import { checkTableKeys } from './check-table-keys.mts';
import { decodeRecord, type PlainRecord } from './decode-record.mts';

/** Input of `parseBudget`. */
type ParseBudgetInput = Readonly<{ index: TomlIndex; value: unknown }>;

type CheckUsdInput = Readonly<{ record: PlainRecord; section: Option.Option<TomlSection> }>;
type HeaderLineInput = Readonly<{ section: Option.Option<TomlSection> }>;

const BUDGET_KEYS: ReadonlySet<string> = new Set(['usd']);

function readHeaderLine({ section }: HeaderLineInput): number {
  if (Option.isSome(section)) {
    return section.value.headerLine;
  }

  return 1;
}

function readUsdLine({ section }: HeaderLineInput): number {
  if (Option.isNone(section)) {
    return 1;
  }

  return section.value.keys.get('usd') ?? section.value.headerLine;
}

type CheckNumberInput = Readonly<{ section: Option.Option<TomlSection>; usd: unknown }>;

function checkUsdValue({ section, usd }: CheckNumberInput): Result.Result<Option.Option<BudgetConfig>, ContractProblem> {
  if (typeof usd !== 'number' || !Number.isFinite(usd) || usd < 0) {
    const line = readUsdLine({ section });
    const shown = JSON.stringify(usd);
    const problem = buildConfigProblem({ line, message: `the budget ${shown} is not a number of dollars of 0 or more` });

    return Result.fail(problem);
  }

  const present = Option.some({ usd });

  return Result.succeed(present);
}

function checkUsd({ record, section }: CheckUsdInput): Result.Result<Option.Option<BudgetConfig>, ContractProblem> {
  const { usd } = record;

  if (usd === undefined) {
    const line = readHeaderLine({ section });
    const problem = buildConfigProblem({ line, message: 'missing field `usd`' });

    return Result.fail(problem);
  }

  return checkUsdValue({ section, usd });
}

type IndexInput = Readonly<{ index: TomlIndex }>;

function readBudgetSection({ index }: IndexInput): Option.Option<TomlSection> {
  const found = index.tables.get('budget');

  return Option.fromUndefinedOr(found);
}

/** Validates the optional `[budget]` table of `tenet.toml`. */
export function parseBudget({ index, value }: ParseBudgetInput): Result.Result<Option.Option<BudgetConfig>, ContractProblem> {
  if (value === undefined) {
    const absent = Option.none<BudgetConfig>();

    return Result.succeed(absent);
  }

  const section = readBudgetSection({ index });
  const decoded = decodeRecord({ value });

  if (Option.isNone(decoded)) {
    const line = readHeaderLine({ section });
    const problem = buildConfigProblem({ line, message: '`[budget]` must be a table' });

    return Result.fail(problem);
  }

  return Result.gen(function* () {
    yield* checkTableKeys({ allowedKeys: BUDGET_KEYS, record: decoded.value, section });

    return yield* checkUsd({ record: decoded.value, section });
  });
}
