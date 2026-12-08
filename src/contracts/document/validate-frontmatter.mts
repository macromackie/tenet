/** Validating the fields of a parsed `CONTRACT.md` frontmatter mapping. */
import { Option, Result, Schema } from 'effect';
import { compileGoverns } from '../settings/index.mts';
import {
  attachHelp,
  attachLocation,
  type ContractProblem,
  countCharacters,
  createProblem,
  isContractName,
  isPackRef,
  Kind,
  type TextLine,
} from '../vocabulary/index.mts';
import { DESCRIPTION_CHARACTERS } from './constants.mts';
import { findFrontmatterKeyLine } from './find-frontmatter-key-line.mts';
import type { Frontmatter } from './types.mts';

/** Context for reporting line-located frontmatter errors. */
export type FrontmatterContext = Readonly<{
  close: number;
  folder: Option.Option<string>;
  lines: readonly TextLine[];
  path: string;
}>;

/** Input of `validateFrontmatter`. */
type ValidateFrontmatterInput = Readonly<{
  context: FrontmatterContext;
  raw: Readonly<Record<string, unknown>>;
}>;

type PlainRecord = Readonly<Record<string, unknown>>;
type FailKeyInput = Readonly<{ context: FrontmatterContext; key: string; message: string }>;
type FailLineOneInput = Readonly<{ message: string; path: string }>;
type CheckFieldInput = Readonly<{ context: FrontmatterContext; raw: PlainRecord }>;
type CheckNameValueInput = Readonly<{ context: FrontmatterContext; name: string }>;
type CheckDescriptionValueInput = Readonly<{ context: FrontmatterContext; description: string }>;
type DecodeGovernsInput = Readonly<{ value: unknown }>;

const ALLOWED_KEYS: ReadonlySet<string> = new Set(['description', 'governs', 'kind', 'name', 'pack']);
const REQUIRED_KEYS = ['name', 'description', 'governs'] as const;
const StringList = Schema.Array(Schema.String);
const decodeStringList = Schema.decodeUnknownOption(StringList, { onExcessProperty: 'error' });
const decodeKind = Schema.decodeUnknownOption(Kind, { onExcessProperty: 'error' });

function failAtKey({ context, key, message }: FailKeyInput): ContractProblem {
  const line = findFrontmatterKeyLine({ close: context.close, key, lines: context.lines });
  const base = createProblem({ message, path: context.path });
  const noColumn = Option.none<number>();

  return attachLocation({ column: noColumn, line, problem: base });
}

function failAtLineOne({ message, path }: FailLineOneInput): ContractProblem {
  const base = createProblem({ message, path });
  const noColumn = Option.none<number>();

  return attachLocation({ column: noColumn, line: 1, problem: base });
}

function checkFrontmatterKeys({ context, raw }: CheckFieldInput): Result.Result<void, ContractProblem> {
  for (const key of Object.keys(raw)) {
    if (!ALLOWED_KEYS.has(key)) {
      const problem = failAtKey({ context, key, message: `the frontmatter has an unknown field \`${key}\`` });

      return Result.fail(problem);
    }
  }

  for (const required of REQUIRED_KEYS) {
    if (!(required in raw) || raw[required] === undefined) {
      const problem = failAtLineOne({
        message: `the frontmatter is not valid YAML: missing field \`${required}\``,
        path: context.path,
      });

      return Result.fail(problem);
    }
  }

  return Result.void;
}

type FolderMismatchInput = Readonly<{ context: FrontmatterContext; folder: string; name: string }>;

function failFolderMismatch({ context, folder, name }: FolderMismatchInput): ContractProblem {
  const quotedName = JSON.stringify(name);
  const quotedFolder = JSON.stringify(folder);
  const message = `the name ${quotedName} differs from the folder name ${quotedFolder}`;
  const base = failAtKey({ context, key: 'name', message });

  return attachHelp({ help: "Make `name` equal to the name of the contract's folder.", problem: base });
}

function checkNameValue({ context, name }: CheckNameValueInput): Result.Result<string, ContractProblem> {
  if (!isContractName({ name })) {
    const quoted = JSON.stringify(name);
    const message = `the name ${quoted} is not lower-case kebab of at most 64 characters`;
    const problem = failAtKey({ context, key: 'name', message });

    return Result.fail(problem);
  }

  if (Option.isSome(context.folder) && context.folder.value !== name) {
    const problem = failFolderMismatch({ context, folder: context.folder.value, name });

    return Result.fail(problem);
  }

  return Result.succeed(name);
}

function checkName({ context, raw }: CheckFieldInput): Result.Result<string, ContractProblem> {
  const { name } = raw;

  if (typeof name !== 'string') {
    const problem = failAtKey({ context, key: 'name', message: 'the name must be a string' });

    return Result.fail(problem);
  }

  return checkNameValue({ context, name });
}

function checkDescriptionValue({ context, description }: CheckDescriptionValueInput): Result.Result<string, ContractProblem> {
  if (description.trim().length === 0) {
    const problem = failAtKey({ context, key: 'description', message: 'the description is empty' });

    return Result.fail(problem);
  }

  if (description.includes('\n')) {
    const problem = failAtKey({ context, key: 'description', message: 'the description is more than one line' });

    return Result.fail(problem);
  }

  if (countCharacters({ text: description }) > DESCRIPTION_CHARACTERS) {
    const problem = failAtKey({ context, key: 'description', message: 'the description is longer than 1024 characters' });

    return Result.fail(problem);
  }

  return Result.succeed(description);
}

function checkDescription({ context, raw }: CheckFieldInput): Result.Result<string, ContractProblem> {
  const { description } = raw;

  if (typeof description !== 'string') {
    const problem = failAtKey({ context, key: 'description', message: 'the description must be a string' });

    return Result.fail(problem);
  }

  return checkDescriptionValue({ context, description });
}

function decodeGovernsValue({ value }: DecodeGovernsInput): Option.Option<readonly string[]> {
  if (typeof value === 'string') {
    return Option.some([value]);
  }

  return decodeStringList(value);
}

function checkGoverns({ context, raw }: CheckFieldInput): Result.Result<readonly string[], ContractProblem> {
  const decodedList = decodeGovernsValue({ value: raw['governs'] });

  if (Option.isNone(decodedList)) {
    const problem = failAtKey({ context, key: 'governs', message: '`governs` must be one string or a list of strings' });

    return Result.fail(problem);
  }

  const compiled = compileGoverns({ globs: decodedList.value });

  if (Result.isFailure(compiled)) {
    const problem = failAtKey({ context, key: 'governs', message: compiled.failure.message });

    return Result.fail(problem);
  }

  return Result.succeed(decodedList.value);
}

function checkKind({ context, raw }: CheckFieldInput): Result.Result<Option.Option<Kind>, ContractProblem> {
  const { kind } = raw;

  if (kind === undefined) {
    const absent = Option.none<Kind>();

    return Result.succeed(absent);
  }

  const decoded = decodeKind(kind);

  if (Option.isSome(decoded)) {
    return Result.succeed(decoded);
  }

  const message = '`kind` must be `function`, `machine`, `boundary`, or `package`';
  const problem = failAtKey({ context, key: 'kind', message });

  return Result.fail(problem);
}

type CheckPackValueInput = Readonly<{ context: FrontmatterContext; pack: unknown }>;

function checkPackValue({ context, pack }: CheckPackValueInput): Result.Result<Option.Option<string>, ContractProblem> {
  if (typeof pack !== 'string' || !isPackRef({ value: pack })) {
    const quoted = JSON.stringify(pack);
    const message = `the pack ${quoted} is not written \`<pack>@<version>\``;
    const problem = failAtKey({ context, key: 'pack', message });

    return Result.fail(problem);
  }

  const present = Option.some(pack);

  return Result.succeed(present);
}

function checkPack({ context, raw }: CheckFieldInput): Result.Result<Option.Option<string>, ContractProblem> {
  const { pack } = raw;

  if (pack === undefined) {
    const absent = Option.none<string>();

    return Result.succeed(absent);
  }

  return checkPackValue({ context, pack });
}

/** Validates a decoded frontmatter mapping against all `CONTRACT.md` frontmatter rules. */
export function validateFrontmatter({
  context,
  raw,
}: ValidateFrontmatterInput): Result.Result<Frontmatter, ContractProblem> {
  return Result.gen(function* () {
    yield* checkFrontmatterKeys({ context, raw });

    const name = yield* checkName({ context, raw });
    const description = yield* checkDescription({ context, raw });
    const governs = yield* checkGoverns({ context, raw });
    const kind = yield* checkKind({ context, raw });
    const pack = yield* checkPack({ context, raw });

    return { description, governs, kind, name, pack };
  });
}
