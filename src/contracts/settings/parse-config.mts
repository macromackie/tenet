/** Parsing and validating `tenet.toml` using Bun's native TOML parser. */
import { Option, Result } from 'effect';
import {
  attachLocation,
  type ContractProblem,
  createProblem,
  splitLines,
} from '../vocabulary/index.mts';
import { CONFIG_FILE } from './constants.mts';
import { scanTomlLines } from './scan-toml-lines.mts';
import type { Config } from './types.mts';
import { decodeRecord, validateConfig } from './validation/index.mts';

/** Input of `parseConfig`. */
type ParseConfigInput = Readonly<{ text: string }>;

type FindTomlSyntaxLineInput = Readonly<{ text: string }>;
type FormatSyntaxMessageInput = Readonly<{ error: unknown }>;
type TryParseTomlInput = Readonly<{ source: string }>;
type FailSyntaxInput = Readonly<{ error: unknown; text: string }>;
type ParsedToml = Readonly<{ value: unknown }>;

function tryParseToml({ source }: TryParseTomlInput): Result.Result<ParsedToml, unknown> {
  return Result.try((): ParsedToml => ({ value: Bun.TOML.parse(source) }));
}

function findTomlSyntaxLine({ text }: FindTomlSyntaxLineInput): number {
  const lines = splitLines({ text });

  for (let index = 0; index < lines.length; index += 1) {
    const prefix = lines
      .slice(0, index + 1)
      .map((line) => line.text)
      .join('\n');

    const attempt = tryParseToml({ source: prefix });

    if (Result.isFailure(attempt)) {
      return index + 1;
    }
  }

  return 1;
}

function formatSyntaxMessage({ error }: FormatSyntaxMessageInput): string {
  if (error instanceof Error) {
    return error.message.trim();
  }

  return 'invalid TOML';
}

function failSyntax({ error, text }: FailSyntaxInput): Result.Result<Config, ContractProblem> {
  const line = findTomlSyntaxLine({ text });
  const message = formatSyntaxMessage({ error });
  const base = createProblem({ message, path: CONFIG_FILE });
  const column = Option.some(1);
  const located = attachLocation({ column, line, problem: base });

  return Result.fail(located);
}

function failRootTable(): Result.Result<Config, ContractProblem> {
  const base = createProblem({ message: 'the configuration root must be a table', path: CONFIG_FILE });
  const noColumn = Option.none<number>();
  const located = attachLocation({ column: noColumn, line: 1, problem: base });

  return Result.fail(located);
}

/** Parses `tenet.toml` text and validates every table, key, and value, returning a located `ContractProblem` on error. */
export function parseConfig({ text }: ParseConfigInput): Result.Result<Config, ContractProblem> {
  const parsed = tryParseToml({ source: text });

  if (Result.isFailure(parsed)) {
    return failSyntax({ error: parsed.failure, text });
  }

  const root = decodeRecord({ value: parsed.success.value });

  if (Option.isNone(root)) {
    return failRootTable();
  }

  const index = scanTomlLines({ text });

  return validateConfig({ index, root: root.value });
}
