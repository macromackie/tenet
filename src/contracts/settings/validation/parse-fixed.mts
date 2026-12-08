/** Validating the `[fixed]` table of `tenet.toml`. */
import { Option, Result, Schema } from 'effect';
import { type ContractProblem, Reshape } from '../../vocabulary/index.mts';
import type { TomlIndex, TomlSection } from '../scan-toml-lines.mts';
import type { Fixed, Surface } from '../types.mts';
import { buildConfigProblem } from './build-config-problem.mts';
import { checkTableKeys } from './check-table-keys.mts';
import { decodeRecord, type PlainRecord } from './decode-record.mts';
import { readKeyLine } from './read-key-line.mts';

/** Input of `parseFixed`. */
type ParseFixedInput = Readonly<{ index: TomlIndex; value: unknown }>;

type ReadFieldInput = Readonly<{ record: PlainRecord; section: Option.Option<TomlSection> }>;

const FIXED_KEYS: ReadonlySet<string> = new Set(['reshape', 'suite', 'surface']);
const StringList = Schema.Array(Schema.String);
const decodeStringList = Schema.decodeUnknownOption(StringList, { onExcessProperty: 'error' });
const decodeReshape = Schema.decodeUnknownOption(Reshape, { onExcessProperty: 'error' });

function readReshape({ record, section }: ReadFieldInput): Result.Result<Option.Option<Reshape>, ContractProblem> {
  const { reshape } = record;

  if (reshape === undefined) {
    const absent = Option.none<Reshape>();

    return Result.succeed(absent);
  }

  const decoded = decodeReshape(reshape);

  if (Option.isSome(decoded)) {
    return Result.succeed(decoded);
  }

  const line = readKeyLine({ key: 'reshape', section });
  const problem = buildConfigProblem({ line, message: '`reshape` must be `off`, `adapters`, or `free`' });

  return Result.fail(problem);
}

function readSuite({ record, section }: ReadFieldInput): Result.Result<Option.Option<string>, ContractProblem> {
  const { suite } = record;

  if (suite === undefined) {
    const absent = Option.none<string>();

    return Result.succeed(absent);
  }

  if (typeof suite !== 'string') {
    const line = readKeyLine({ key: 'suite', section });
    const problem = buildConfigProblem({ line, message: '`suite` must be a string' });

    return Result.fail(problem);
  }

  const present = Option.some(suite);

  return Result.succeed(present);
}

type DecodeSurfaceInput = Readonly<{ section: Option.Option<TomlSection>; surface: unknown }>;

function decodeSurfaceValue({ section, surface }: DecodeSurfaceInput): Result.Result<Option.Option<Surface>, ContractProblem> {
  if (surface === 'all') {
    const all = Option.some<Surface>('all');

    return Result.succeed(all);
  }

  const list = decodeStringList(surface);

  if (Option.isSome(list)) {
    const globs = Option.some<Surface>(list.value);

    return Result.succeed(globs);
  }

  const line = readKeyLine({ key: 'surface', section });
  const problem = buildConfigProblem({ line, message: '`surface` is "all" or a list of globs' });

  return Result.fail(problem);
}

function readSurface({ record, section }: ReadFieldInput): Result.Result<Option.Option<Surface>, ContractProblem> {
  const { surface } = record;

  if (surface === undefined) {
    const absent = Option.none<Surface>();

    return Result.succeed(absent);
  }

  return decodeSurfaceValue({ section, surface });
}

type IndexInput = Readonly<{ index: TomlIndex }>;

function readFixedSection({ index }: IndexInput): Option.Option<TomlSection> {
  const found = index.tables.get('fixed');

  return Option.fromUndefinedOr(found);
}

/** Validates the optional `[fixed]` table of `tenet.toml`. */
export function parseFixed({ index, value }: ParseFixedInput): Result.Result<Option.Option<Fixed>, ContractProblem> {
  if (value === undefined) {
    const absent = Option.none<Fixed>();

    return Result.succeed(absent);
  }

  const section = readFixedSection({ index });
  const decoded = decodeRecord({ value });

  if (Option.isNone(decoded)) {
    const line = readKeyLine({ key: 'fixed', section });
    const problem = buildConfigProblem({ line, message: '`[fixed]` must be a table' });

    return Result.fail(problem);
  }

  return Result.gen(function* () {
    yield* checkTableKeys({ allowedKeys: FIXED_KEYS, record: decoded.value, section });

    const reshape = yield* readReshape({ record: decoded.value, section });
    const suite = yield* readSuite({ record: decoded.value, section });
    const surface = yield* readSurface({ record: decoded.value, section });

    return Option.some({ reshape, suite, surface });
  });
}
