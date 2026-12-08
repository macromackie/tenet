/** Validating the `[pack]` table of `tenet.toml`. */
import { Option, Result, Schema } from 'effect';
import { type ContractProblem, isPackRef } from '../../vocabulary/index.mts';
import type { TomlIndex, TomlSection } from '../scan-toml-lines.mts';
import { buildConfigProblem } from './build-config-problem.mts';
import { checkTableKeys } from './check-table-keys.mts';
import { decodeRecord, type PlainRecord } from './decode-record.mts';
import { readKeyLine } from './read-key-line.mts';

/** Input of `parsePack`. */
type ParsePackInput = Readonly<{ index: TomlIndex; value: unknown }>;

/** Validated `[pack]` raw record and optional `use` list. */
type ParsedPack = Readonly<{
  packRaw: Option.Option<PlainRecord>;
  uses: Option.Option<readonly string[]>;
}>;

type ValidateUsesInput = Readonly<{ section: Option.Option<TomlSection>; uses: readonly string[] }>;
type ParseUsesInput = Readonly<{ section: Option.Option<TomlSection>; value: unknown }>;

const PACK_KEYS: ReadonlySet<string> = new Set(['exempt', 'use']);
const StringList = Schema.Array(Schema.String);
const decodeStringList = Schema.decodeUnknownOption(StringList, { onExcessProperty: 'error' });

function validateUses({ section, uses }: ValidateUsesInput): Result.Result<Option.Option<readonly string[]>, ContractProblem> {
  const invalid = uses.find((item) => !isPackRef({ value: item }));

  if (invalid !== undefined) {
    const line = readKeyLine({ key: 'use', section });
    const quoted = JSON.stringify(invalid);
    const problem = buildConfigProblem({ line, message: `the pack ${quoted} is not written \`<pack>@<version>\`` });

    return Result.fail(problem);
  }

  const present = Option.some(uses);

  return Result.succeed(present);
}

function decodeUsesList({ section, value }: ParseUsesInput): Result.Result<readonly string[], ContractProblem> {
  if (typeof value === 'string') {
    return Result.succeed([value]);
  }

  const list = decodeStringList(value);

  if (Option.isSome(list)) {
    return Result.succeed(list.value);
  }

  const line = readKeyLine({ key: 'use', section });
  const problem = buildConfigProblem({ line, message: '`use` must be one string or a list of strings' });

  return Result.fail(problem);
}

function parseUses({ section, value }: ParseUsesInput): Result.Result<Option.Option<readonly string[]>, ContractProblem> {
  if (value === undefined) {
    const absent = Option.none<readonly string[]>();

    return Result.succeed(absent);
  }

  return Result.gen(function* () {
    const uses = yield* decodeUsesList({ section, value });

    return yield* validateUses({ section, uses });
  });
}

function createEmptyPack(): ParsedPack {
  return { packRaw: Option.none(), uses: Option.none() };
}

type IndexInput = Readonly<{ index: TomlIndex }>;

function readPackSection({ index }: IndexInput): Option.Option<TomlSection> {
  const found = index.tables.get('pack');

  return Option.fromUndefinedOr(found);
}

/** Validates the optional `[pack]` table of `tenet.toml`. */
export function parsePack({ index, value }: ParsePackInput): Result.Result<ParsedPack, ContractProblem> {
  if (value === undefined) {
    const empty = createEmptyPack();

    return Result.succeed(empty);
  }

  const section = readPackSection({ index });
  const decoded = decodeRecord({ value });

  if (Option.isNone(decoded)) {
    const line = readKeyLine({ key: 'pack', section });
    const problem = buildConfigProblem({ line, message: '`[pack]` must be a table' });

    return Result.fail(problem);
  }

  return Result.gen(function* () {
    yield* checkTableKeys({ allowedKeys: PACK_KEYS, record: decoded.value, section });

    const uses = yield* parseUses({ section, value: decoded.value['use'] });

    return { packRaw: decoded, uses };
  });
}
