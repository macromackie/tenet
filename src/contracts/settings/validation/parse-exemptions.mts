/** Validating `[[exempt]]` and `[[pack.exempt]]` lists from `tenet.toml`. */
import { Option, Result } from 'effect';
import { GlobError, isExempt } from '../../../protocol/index.mts';
import { type ContractProblem, isContractName } from '../../vocabulary/index.mts';
import type { TomlIndex, TomlSection } from '../scan-toml-lines.mts';
import type { Exempt, PackExempt } from '../types.mts';
import { buildConfigProblem } from './build-config-problem.mts';
import { checkTableKeys } from './check-table-keys.mts';
import { decodeRecord, type PlainRecord } from './decode-record.mts';

/** Input of `parseExemptions`. */
type ParseExemptionsInput = Readonly<{
  index: TomlIndex;
  packRaw: Option.Option<PlainRecord>;
  rawExempt: unknown;
}>;

/** Validated exemption lists from `tenet.toml`. */
type ValidatedExemptions = Readonly<{
  exempt: readonly Exempt[];
  packExempt: readonly PackExempt[];
}>;

type ReadEntrySectionInput = Readonly<{ index: TomlIndex; name: string; position: number }>;
type ReadSectionLineInput = Readonly<{ section: Option.Option<TomlSection> }>;
type ReadKeyLineInput = Readonly<{ key: string; section: Option.Option<TomlSection> }>;
type ReadRequiredTextInput = Readonly<{ key: string; record: PlainRecord; section: Option.Option<TomlSection> }>;
type CheckGlobInput = Readonly<{ glob: string; section: Option.Option<TomlSection> }>;
type ParseEntryInput = Readonly<{ item: unknown; section: Option.Option<TomlSection> }>;
type ParseListInput = Readonly<{ index: TomlIndex; raw: unknown }>;
type ReadOptionalContractInput = Readonly<{ record: PlainRecord; section: Option.Option<TomlSection> }>;

const EXEMPT_KEYS: ReadonlySet<string> = new Set(['path', 'reason']);
const PACK_EXEMPT_KEYS: ReadonlySet<string> = new Set(['contract', 'path', 'reason']);

function readEntrySection({ index, name, position }: ReadEntrySectionInput): Option.Option<TomlSection> {
  const entries = index.arrays.get(name);
  const found = entries?.[position];

  return Option.fromUndefinedOr(found);
}

function readSectionLine({ section }: ReadSectionLineInput): number {
  if (Option.isSome(section)) {
    return section.value.headerLine;
  }

  return 1;
}

function readKeyLine({ key, section }: ReadKeyLineInput): number {
  if (Option.isNone(section)) {
    return 1;
  }

  return section.value.keys.get(key) ?? section.value.headerLine;
}

function readRequiredText({ key, record, section }: ReadRequiredTextInput): Result.Result<string, ContractProblem> {
  if (!(key in record)) {
    const line = readSectionLine({ section });
    const problem = buildConfigProblem({ line, message: `missing field \`${key}\`` });

    return Result.fail(problem);
  }

  const value = record[key];

  if (typeof value !== 'string') {
    const line = readKeyLine({ key, section });
    const problem = buildConfigProblem({ line, message: `\`${key}\` must be a string` });

    return Result.fail(problem);
  }

  return Result.succeed(value);
}

type FormatGlobFailureInput = Readonly<{ failure: unknown; glob: string }>;

function formatGlobFailure({ failure, glob }: FormatGlobFailureInput): string {
  if (failure instanceof GlobError) {
    return failure.message;
  }

  const quoted = JSON.stringify(glob);

  return `the glob ${quoted} is not valid`;
}

function checkExemptGlob({ glob, section }: CheckGlobInput): Result.Result<string, ContractProblem> {
  const checked = Result.try(() => isExempt({ exempt: [glob], path: '' }));

  if (Result.isFailure(checked)) {
    const line = readKeyLine({ key: 'path', section });
    const message = formatGlobFailure({ failure: checked.failure, glob });
    const problem = buildConfigProblem({ line, message });

    return Result.fail(problem);
  }

  return Result.succeed(glob);
}

type ValidateContractValueInput = Readonly<{ contract: unknown; section: Option.Option<TomlSection> }>;

function validateContractValue({
  contract,
  section,
}: ValidateContractValueInput): Result.Result<Option.Option<string>, ContractProblem> {
  const line = readKeyLine({ key: 'contract', section });

  if (typeof contract !== 'string') {
    const problem = buildConfigProblem({ line, message: '`contract` must be a string' });

    return Result.fail(problem);
  }

  if (!isContractName({ name: contract })) {
    const quoted = JSON.stringify(contract);
    const problem = buildConfigProblem({ line, message: `the contract ${quoted} is not a contract name` });

    return Result.fail(problem);
  }

  const present = Option.some(contract);

  return Result.succeed(present);
}

function readOptionalContract({
  record,
  section,
}: ReadOptionalContractInput): Result.Result<Option.Option<string>, ContractProblem> {
  const { contract } = record;

  if (contract === undefined) {
    const absent = Option.none<string>();

    return Result.succeed(absent);
  }

  return validateContractValue({ contract, section });
}

function parseExemptEntry({ item, section }: ParseEntryInput): Result.Result<Exempt, ContractProblem> {
  const decoded = decodeRecord({ value: item });

  if (Option.isNone(decoded)) {
    const line = readSectionLine({ section });
    const problem = buildConfigProblem({ line, message: 'an `[[exempt]]` entry must be a table' });

    return Result.fail(problem);
  }

  return Result.gen(function* () {
    yield* checkTableKeys({ allowedKeys: EXEMPT_KEYS, record: decoded.value, section });

    const path = yield* readRequiredText({ key: 'path', record: decoded.value, section });
    const reason = yield* readRequiredText({ key: 'reason', record: decoded.value, section });
    const validPath = yield* checkExemptGlob({ glob: path, section });

    return { path: validPath, reason };
  });
}

function parsePackExemptEntry({ item, section }: ParseEntryInput): Result.Result<PackExempt, ContractProblem> {
  const decoded = decodeRecord({ value: item });

  if (Option.isNone(decoded)) {
    const line = readSectionLine({ section });
    const problem = buildConfigProblem({ line, message: 'a `[[pack.exempt]]` entry must be a table' });

    return Result.fail(problem);
  }

  return Result.gen(function* () {
    yield* checkTableKeys({ allowedKeys: PACK_EXEMPT_KEYS, record: decoded.value, section });

    const path = yield* readRequiredText({ key: 'path', record: decoded.value, section });
    const reason = yield* readRequiredText({ key: 'reason', record: decoded.value, section });
    const contract = yield* readOptionalContract({ record: decoded.value, section });
    const validPath = yield* checkExemptGlob({ glob: path, section });

    return { contract, path: validPath, reason };
  });
}

function parseExemptList({ index, raw }: ParseListInput): Result.Result<readonly Exempt[], ContractProblem> {
  if (raw === undefined) {
    return Result.succeed([]);
  }

  if (!Array.isArray(raw)) {
    const problem = buildConfigProblem({ line: 1, message: '`exempt` must be an array of tables' });

    return Result.fail(problem);
  }

  return Result.gen(function* () {
    const results: Exempt[] = [];

    for (let position = 0; position < raw.length; position += 1) {
      const section = readEntrySection({ index, name: 'exempt', position });
      const entry = yield* parseExemptEntry({ item: raw[position], section });

      results.push(entry);
    }

    return results;
  });
}

function parsePackExemptList({ index, raw }: ParseListInput): Result.Result<readonly PackExempt[], ContractProblem> {
  if (raw === undefined) {
    return Result.succeed([]);
  }

  if (!Array.isArray(raw)) {
    const problem = buildConfigProblem({ line: 1, message: '`pack.exempt` must be an array of tables' });

    return Result.fail(problem);
  }

  return Result.gen(function* () {
    const results: PackExempt[] = [];

    for (let position = 0; position < raw.length; position += 1) {
      const section = readEntrySection({ index, name: 'pack.exempt', position });
      const entry = yield* parsePackExemptEntry({ item: raw[position], section });

      results.push(entry);
    }

    return results;
  });
}

type ReadPackRawExemptInput = Readonly<{ packRaw: Option.Option<PlainRecord> }>;

function readPackRawExempt({ packRaw }: ReadPackRawExemptInput): Option.Option<unknown> {
  if (Option.isSome(packRaw) && 'exempt' in packRaw.value) {
    return Option.some(packRaw.value['exempt']);
  }

  return Option.none();
}

/** Validates `[[exempt]]` and `[[pack.exempt]]` entries from parsed `tenet.toml`. */
export function parseExemptions({
  index,
  packRaw,
  rawExempt,
}: ParseExemptionsInput): Result.Result<ValidatedExemptions, ContractProblem> {
  return Result.gen(function* () {
    const exempt = yield* parseExemptList({ index, raw: rawExempt });
    const rawPackOption = readPackRawExempt({ packRaw });
    const rawPack = Option.getOrUndefined(rawPackOption);
    const packExempt = yield* parsePackExemptList({ index, raw: rawPack });

    return { exempt, packExempt };
  });
}
