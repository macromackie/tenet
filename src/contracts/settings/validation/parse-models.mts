/** Validating the `[models]` table of `tenet.toml`. */
import { Option, Result } from 'effect';
import type { ContractProblem } from '../../vocabulary/index.mts';
import type { TomlIndex, TomlSection } from '../scan-toml-lines.mts';
import type { ModelsConfig } from '../types.mts';
import { buildConfigProblem } from './build-config-problem.mts';
import { checkTableKeys } from './check-table-keys.mts';
import { decodeRecord, type PlainRecord } from './decode-record.mts';

/** Input of `parseModels`. */
type ParseModelsInput = Readonly<{ index: TomlIndex; value: unknown }>;

type ReadModelKeyInput = Readonly<{ key: string; record: PlainRecord; section: Option.Option<TomlSection> }>;
type CheckModelsInput = Readonly<{ record: PlainRecord; section: Option.Option<TomlSection> }>;
type HeaderLineInput = Readonly<{ section: Option.Option<TomlSection> }>;

const MODELS_KEYS: ReadonlySet<string> = new Set(['examiner', 'keeper', 'lead']);

function readHeaderLine({ section }: HeaderLineInput): number {
  if (Option.isSome(section)) {
    return section.value.headerLine;
  }

  return 1;
}

type ReadModelKeyLineInput = Readonly<{ key: string; section: Option.Option<TomlSection> }>;

function readModelKeyLine({ key, section }: ReadModelKeyLineInput): number {
  if (Option.isNone(section)) {
    return 1;
  }

  return section.value.keys.get(key) ?? section.value.headerLine;
}

type ValidateModelTextInput = Readonly<{ key: string; section: Option.Option<TomlSection>; value: unknown }>;

function validateModelText({ key, section, value }: ValidateModelTextInput): Result.Result<Option.Option<string>, ContractProblem> {
  if (typeof value !== 'string') {
    const line = readModelKeyLine({ key, section });
    const problem = buildConfigProblem({ line, message: `\`${key}\` must be a string` });

    return Result.fail(problem);
  }

  if (value.trim().length === 0) {
    const line = readHeaderLine({ section });
    const problem = buildConfigProblem({ line, message: 'a model id is empty' });

    return Result.fail(problem);
  }

  const present = Option.some(value);

  return Result.succeed(present);
}

function readModelKey({ key, record, section }: ReadModelKeyInput): Result.Result<Option.Option<string>, ContractProblem> {
  const value = record[key];

  if (value === undefined) {
    const absent = Option.none<string>();

    return Result.succeed(absent);
  }

  return validateModelText({ key, section, value });
}

function decodeModelFields({ record, section }: CheckModelsInput): Result.Result<Option.Option<ModelsConfig>, ContractProblem> {
  return Result.gen(function* () {
    const examiner = yield* readModelKey({ key: 'examiner', record, section });
    const keeper = yield* readModelKey({ key: 'keeper', record, section });
    const lead = yield* readModelKey({ key: 'lead', record, section });

    return Option.some({ examiner, keeper, lead });
  });
}

type IndexInput = Readonly<{ index: TomlIndex }>;

function readModelsSection({ index }: IndexInput): Option.Option<TomlSection> {
  const found = index.tables.get('models');

  return Option.fromUndefinedOr(found);
}

/** Validates the optional `[models]` table of `tenet.toml`. */
export function parseModels({ index, value }: ParseModelsInput): Result.Result<Option.Option<ModelsConfig>, ContractProblem> {
  if (value === undefined) {
    const absent = Option.none<ModelsConfig>();

    return Result.succeed(absent);
  }

  const section = readModelsSection({ index });
  const decoded = decodeRecord({ value });

  if (Option.isNone(decoded)) {
    const line = readHeaderLine({ section });
    const problem = buildConfigProblem({ line, message: '`[models]` must be a table' });

    return Result.fail(problem);
  }

  return Result.gen(function* () {
    yield* checkTableKeys({ allowedKeys: MODELS_KEYS, record: decoded.value, section });

    return yield* decodeModelFields({ record: decoded.value, section });
  });
}
