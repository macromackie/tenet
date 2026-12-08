/** Reading and schema-decoding a JSON file under `assets/` with exact line/column error locations. */
import { Option, Result, type Schema } from 'effect';
import {
  attachLocation,
  type ContractProblem,
  createProblem,
  findLineColumn,
  type LineColumn,
} from '../../vocabulary/index.mts';
import type { AssetFile } from '../types.mts';
import { readAssetText } from './read-asset-text.mts';

/** Input of `readAssetJson`. */
type ReadAssetJsonInput<Value> = Readonly<{
  decode: (value: unknown) => Result.Result<Value, Schema.SchemaError>;
  file: AssetFile;
}>;

type ParsedJson = Readonly<{ value: unknown }>;
type SyntaxLocationInput = Readonly<{ error: unknown; text: string }>;
type SchemaKeysInput = Readonly<{ message: string }>;
type FindKeyLocationInput = Readonly<{ keys: readonly string[]; text: string }>;
type BuildJsonFailureInput = Readonly<{ location: LineColumn; message: string; path: string }>;
type ParseJsonInput = Readonly<{ text: string }>;

type DecodeJsonTextInput<Value> = Readonly<{
  decode: (value: unknown) => Result.Result<Value, Schema.SchemaError>;
  file: AssetFile;
  text: string;
}>;

const KEY_IN_MESSAGE_PATTERN = /at \["(?<key>[^"]+)"/gv;
const POSITION_PATTERN = /position (?<offset>\d+)/v;
const LINE_COL_PATTERN = /line (?<line>\d+) column (?<column>\d+)/v;

function findLineColMatch({ message }: SchemaKeysInput): Option.Option<LineColumn> {
  const matched = LINE_COL_PATTERN.exec(message);
  const lineText = matched?.groups?.['line'];
  const columnText = matched?.groups?.['column'];

  if (lineText === undefined || columnText === undefined) {
    return Option.none();
  }

  const parsedLine = Number(lineText);
  const parsedColumn = Number(columnText);
  const line = Math.max(parsedLine, 1);
  const column = Math.max(parsedColumn, 1);

  return Option.some({ column, line });
}

function findSyntaxLocation({ error, text }: SyntaxLocationInput): LineColumn {
  if (!(error instanceof Error)) {
    return { column: 1, line: 1 };
  }

  const lineCol = findLineColMatch({ message: error.message });

  if (Option.isSome(lineCol)) {
    return lineCol.value;
  }

  const position = POSITION_PATTERN.exec(error.message)?.groups?.['offset'];

  if (position !== undefined) {
    const offset = Number(position);

    return findLineColumn({ offset, text });
  }

  return { column: 1, line: 1 };
}

function extractSchemaKeys({ message }: SchemaKeysInput): readonly string[] {
  const keys: string[] = [];

  for (const matched of message.matchAll(KEY_IN_MESSAGE_PATTERN)) {
    const key = matched.groups?.['key'];

    if (key !== undefined) {
      keys.push(key);
    }
  }

  return keys;
}

function findSchemaKeyLocation({ keys, text }: FindKeyLocationInput): LineColumn {
  for (const key of keys) {
    const needle = JSON.stringify(key);
    const offset = text.indexOf(needle);

    if (offset !== -1) {
      return findLineColumn({ offset, text });
    }
  }

  return { column: 1, line: 1 };
}

function buildJsonProblem({ location, message, path }: BuildJsonFailureInput): ContractProblem {
  const cleaned = message.split(' at line ')[0] ?? message;
  const base = createProblem({ message: `the file is not valid: ${cleaned}`, path });
  const column = Option.some(location.column);

  return attachLocation({ column, line: location.line, problem: base });
}

function parseJsonValue({ text }: ParseJsonInput): Result.Result<ParsedJson, unknown> {
  return Result.try((): ParsedJson => ({ value: JSON.parse(text) }));
}

type FailSyntaxInput = Readonly<{ error: unknown; path: string; text: string }>;
type FailSchemaInput = Readonly<{ error: Schema.SchemaError; path: string; text: string }>;

function failSyntax({ error, path, text }: FailSyntaxInput): ContractProblem {
  const location = findSyntaxLocation({ error, text });

  if (error instanceof Error) {
    return buildJsonProblem({ location, message: error.message, path });
  }

  return buildJsonProblem({ location, message: 'invalid JSON', path });
}

function failSchema({ error, path, text }: FailSchemaInput): ContractProblem {
  const keys = extractSchemaKeys({ message: error.message });
  const location = findSchemaKeyLocation({ keys, text });
  const firstLine = error.message.split('\n')[0] ?? error.message;

  return buildJsonProblem({ location, message: firstLine, path });
}

function decodeJsonText<Value>({
  decode,
  file,
  text,
}: DecodeJsonTextInput<Value>): Result.Result<Option.Option<Value>, ContractProblem> {
  const parsed = parseJsonValue({ text });

  if (Result.isFailure(parsed)) {
    const problem = failSyntax({ error: parsed.failure, path: file.shown, text });

    return Result.fail(problem);
  }

  const decoded = decode(parsed.success.value);

  if (Result.isFailure(decoded)) {
    const problem = failSchema({ error: decoded.failure, path: file.shown, text });

    return Result.fail(problem);
  }

  const present = Option.some(decoded.success);

  return Result.succeed(present);
}

/** Reads and decodes a JSON asset file, returning `Option.none()` when absent or a located `ContractProblem` when invalid. */
export async function readAssetJson<Value>({
  decode,
  file,
}: ReadAssetJsonInput<Value>): Promise<Result.Result<Option.Option<Value>, ContractProblem>> {
  const textResult = await readAssetText({ file });

  if (Result.isFailure(textResult)) {
    return Result.fail(textResult.failure);
  }

  if (Option.isNone(textResult.success)) {
    const absent = Option.none<Value>();

    return Result.succeed(absent);
  }

  return decodeJsonText({ decode, file, text: textResult.success.value });
}
