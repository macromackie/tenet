/** Parsing the YAML frontmatter block of `CONTRACT.md` using Bun's native YAML parser. */
import { Option, Result, Schema } from 'effect';
import {
  attachHelp,
  attachLocation,
  type ContractProblem,
  createProblem,
  sliceLines,
  type TextLine,
} from '../vocabulary/index.mts';
import { findFrontmatterClose } from './find-frontmatter-close.mts';
import type { Frontmatter } from './types.mts';
import { type FrontmatterContext, validateFrontmatter } from './validate-frontmatter.mts';

/** Input of `readFrontmatter`. */
type ReadFrontmatterInput = Readonly<{
  folder: Option.Option<string>;
  lines: readonly TextLine[];
  path: string;
  text: string;
}>;

/** Parsed frontmatter and the 0-based line index where the Markdown body begins. */
type ParsedFrontmatter = Readonly<{
  body: number;
  frontmatter: Frontmatter;
}>;

type ParsedYaml = Readonly<{ value: unknown }>;
type TryYamlInput = Readonly<{ source: string }>;
type LocateYamlInput = Readonly<{ close: number; lines: readonly TextLine[] }>;
type LocateColumnInput = Readonly<{ lineNumber: number; lines: readonly TextLine[] }>;
type YamlSyntaxFailureInput = Readonly<{ close: number; error: unknown; lines: readonly TextLine[]; path: string }>;
type PathOnlyInput = Readonly<{ path: string }>;
type DecodeMappingInput = Readonly<{ value: unknown }>;
type FormatReasonInput = Readonly<{ error: unknown }>;

const FIRST_YAML_LINE = 2;
const COLON_SPACE_WIDTH = 2;
const PlainObject = Schema.Record(Schema.String, Schema.Unknown);
const decodePlainObject = Schema.decodeUnknownOption(PlainObject, { onExcessProperty: 'error' });

function tryParseYaml({ source }: TryYamlInput): Result.Result<ParsedYaml, unknown> {
  return Result.try((): ParsedYaml => ({ value: Bun.YAML.parse(source) }));
}

function findYamlSyntaxLine({ close, lines }: LocateYamlInput): number {
  const yamlLines = lines.slice(1, close);

  for (let index = 0; index < yamlLines.length; index += 1) {
    const prefix = yamlLines
      .slice(0, index + 1)
      .map((line) => line.text)
      .join('\n');

    const attempt = tryParseYaml({ source: prefix });

    if (Result.isFailure(attempt)) {
      return index + FIRST_YAML_LINE;
    }
  }

  return FIRST_YAML_LINE;
}

function findYamlSyntaxColumn({ lineNumber, lines }: LocateColumnInput): number {
  const lineText = lines[lineNumber - 1]?.text ?? '';
  const firstColon = lineText.indexOf(': ');

  if (firstColon !== -1) {
    const secondColon = lineText.indexOf(': ', firstColon + COLON_SPACE_WIDTH);

    if (secondColon !== -1) {
      return secondColon + 1;
    }
  }

  return 1;
}

function readYamlErrorReason({ error }: FormatReasonInput): string {
  if (!(error instanceof Error)) {
    return 'invalid YAML';
  }

  const rawMessage = error.message.trim();

  return rawMessage.split(' at line ')[0] ?? rawMessage;
}

function buildYamlSyntaxProblem({ close, error, lines, path }: YamlSyntaxFailureInput): ContractProblem {
  const reason = readYamlErrorReason({ error });
  const line = findYamlSyntaxLine({ close, lines });
  const column = findYamlSyntaxColumn({ lineNumber: line, lines });
  const base = createProblem({ message: `the frontmatter is not valid YAML: ${reason}`, path });
  const columnOption = Option.some(column);
  const located = attachLocation({ column: columnOption, line, problem: base });

  return attachHelp({
    help: 'Quote a value that holds `: ` or starts with `*`, `!` or `&`.',
    problem: located,
  });
}

function failMissingOpener({ path }: PathOnlyInput): Result.Result<ParsedFrontmatter, ContractProblem> {
  const base = createProblem({ message: 'the document does not open with `---` frontmatter', path });
  const noColumn = Option.none<number>();
  const located = attachLocation({ column: noColumn, line: 1, problem: base });

  const helped = attachHelp({
    help: 'Start the file with `---`, the keys name, description and governs, and `---`.',
    problem: located,
  });

  return Result.fail(helped);
}

function decodeYamlMapping({ value }: DecodeMappingInput): Option.Option<Readonly<Record<string, unknown>>> {
  if (Array.isArray(value)) {
    return Option.none();
  }

  return decodePlainObject(value);
}

type ParseYamlMappingInput = Readonly<{ close: number; lines: readonly TextLine[]; path: string; text: string }>;

function buildNonMappingProblem({ path }: PathOnlyInput): ContractProblem {
  const base = createProblem({ message: 'the frontmatter is not a YAML mapping', path });
  const noColumn = Option.none<number>();

  return attachLocation({ column: noColumn, line: 1, problem: base });
}

function parseYamlMapping({
  close,
  lines,
  path,
  text,
}: ParseYamlMappingInput): Result.Result<Readonly<Record<string, unknown>>, ContractProblem> {
  const yaml = sliceLines({ from: 1, lines, text, to: close });
  const parsed = tryParseYaml({ source: yaml });

  if (Result.isFailure(parsed)) {
    const problem = buildYamlSyntaxProblem({ close, error: parsed.failure, lines, path });

    return Result.fail(problem);
  }

  const decoded = decodeYamlMapping({ value: parsed.success.value });

  if (Option.isNone(decoded)) {
    const problem = buildNonMappingProblem({ path });

    return Result.fail(problem);
  }

  return Result.succeed(decoded.value);
}

/** Reads and validates the opening YAML frontmatter of `CONTRACT.md`, returning it and the body start line index. */
export function readFrontmatter({
  folder,
  lines,
  path,
  text,
}: ReadFrontmatterInput): Result.Result<ParsedFrontmatter, ContractProblem> {
  const close = findFrontmatterClose({ lines });

  if (Option.isNone(close)) {
    return failMissingOpener({ path });
  }

  return Result.gen(function* () {
    const raw = yield* parseYamlMapping({ close: close.value, lines, path, text });
    const context: FrontmatterContext = { close: close.value, folder, lines, path };
    const frontmatter = yield* validateFrontmatter({ context, raw });

    return { body: close.value + 1, frontmatter };
  });
}
