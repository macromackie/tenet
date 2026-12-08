/** Parsing one contract document's frontmatter and clause headers. */
import { Option } from 'effect';
import { deriveClauseId, listGovernsProblems } from '../../protocol/index.mts';
import { buildSyncError } from '../build-sync-error.mts';
import { MAX_NAME_LENGTH, NAME_PATTERN, NOT_FOUND } from '../constants.mts';

const QUOTED_VALUE = /^".*"$/v;
const SINGLE_QUOTED = /^'.*'$/v;
const LIST_ITEM_PREFIX = /^\s+-\s+/v;
const FENCE = '---';
const CLAUSE_HEADING = '## ';
const CODE_FENCE = /^`{3,}|^~{3,}/v;

/** Parsed frontmatter and clause headers of a contract document. */
export type ParsedDocument = {
  readonly clauses: readonly { readonly id: string; readonly line: number; readonly source: string }[];
  readonly description: string;
  readonly governs: readonly string[];
  readonly name: string;
  readonly pack: Option.Option<string>;
};

/** Input of `parseDocument`. */
type ParseDocumentInput = { readonly path: string; readonly text: string };

type RawInput = { readonly raw: string };
type LinesPathInput = { readonly lines: readonly string[]; readonly path: string };

type FrontmatterState = {
  readonly governs: readonly string[];
  readonly inGoverns: boolean;
  readonly scalars: ReadonlyMap<string, string>;
};

type StepFrontmatterInput = { readonly line: string; readonly state: FrontmatterState };
type ApplyGovernsInput = { readonly rest: string; readonly state: FrontmatterState };
type ReadFrontmatterInput = { readonly close: number; readonly lines: readonly string[] };
type ReadClausesInput = { readonly bodyStart: number; readonly lines: readonly string[] };
type ReadOneClauseInput = { readonly index: number; readonly lines: readonly string[] };
type VerifyGovernsInput = { readonly governs: readonly string[]; readonly path: string };
type ValidateMetaInput = { readonly governs: readonly string[]; readonly path: string; readonly scalars: ReadonlyMap<string, string> };
type NameInput = { readonly name: string };

/** Tell whether `name` is lower-case kebab of at most 64 characters. */
function isValidName({ name }: NameInput): boolean {
  return name.length <= MAX_NAME_LENGTH && NAME_PATTERN.test(name);
}

/** Unquote a YAML scalar value when double- or single-quoted. */
function readScalar({ raw }: RawInput): string {
  const value = raw.trim();

  if (QUOTED_VALUE.test(value)) {
    const parsed: unknown = JSON.parse(value);

    if (typeof parsed === 'string') {
      return parsed;
    }
  }

  if (SINGLE_QUOTED.test(value)) {
    return value.slice(1, -1).replaceAll("''", "'");
  }

  return value;
}

/** Apply a `governs:` header line into updated state. */
function applyGovernsKey({ rest, state }: ApplyGovernsInput): FrontmatterState {
  if (rest.length > 0) {
    const glob = readScalar({ raw: rest });

    return { ...state, governs: [...state.governs, glob], inGoverns: false };
  }

  return { ...state, inGoverns: true };
}

/** Parse a non-list `key: value` frontmatter line into updated state. */
function readKeyValueLine({ line, state }: StepFrontmatterInput): FrontmatterState {
  const colon = line.indexOf(':');

  if (colon === NOT_FOUND) {
    return { ...state, inGoverns: false };
  }

  const key = line.slice(0, colon).trim();
  const rest = line.slice(colon + 1).trim();

  if (key === 'governs') {
    return applyGovernsKey({ rest, state });
  }

  const value = readScalar({ raw: rest });
  const nextScalars = new Map([...state.scalars, [key, value]]);

  return { ...state, inGoverns: false, scalars: nextScalars };
}

/** Process one trimmed frontmatter line into updated `FrontmatterState`. */
function readFrontmatterLine({ line, state }: StepFrontmatterInput): FrontmatterState {
  if (state.inGoverns && LIST_ITEM_PREFIX.test(line)) {
    const stripped = line.replace(LIST_ITEM_PREFIX, '');
    const glob = readScalar({ raw: stripped });

    return { ...state, governs: [...state.governs, glob] };
  }

  return readKeyValueLine({ line, state });
}

/** Extract frontmatter scalars and `governs` items from lines between `---` fences. */
function readFrontmatter({ close, lines }: ReadFrontmatterInput): { readonly governs: readonly string[]; readonly scalars: ReadonlyMap<string, string> } {
  let state: FrontmatterState = { governs: [], inGoverns: false, scalars: new Map() };

  for (const rawLine of lines.slice(1, close)) {
    const line = rawLine.trimEnd();

    if (line.trim().length > 0) {
      state = readFrontmatterLine({ line, state });
    }
  }

  return { governs: state.governs, scalars: state.scalars };
}

/** Find the closing `---` fence line index, throwing when frontmatter is missing or unclosed. */
function findFrontmatterClose({ lines, path }: LinesPathInput): number {
  if (lines[0]?.trimEnd() !== FENCE) {
    throw buildSyncError({ problem: { message: 'the document has no frontmatter', path } });
  }

  for (let index = 1; index < lines.length; index += 1) {
    if (lines[index]?.trimEnd() === FENCE) {
      return index;
    }
  }

  throw buildSyncError({ problem: { message: 'the document frontmatter is not closed', path } });
}

/** Build one parsed clause header from a `## ` heading at `index`. */
function readOneClause({ index, lines }: ReadOneClauseInput): { readonly id: string; readonly line: number; readonly source: string } {
  const heading = lines[index] ?? '';
  const sentence = heading.slice(CLAUSE_HEADING.length).trim();
  const nextNonEmpty = lines.slice(index + 1).find((candidate) => candidate.trim().length > 0);
  const source = nextNonEmpty?.trim() ?? '';
  const id = deriveClauseId({ sentence });

  return { id, line: index + 1, source };
}

/** Extract clause headings and their first non-empty source lines outside fenced code blocks. */
function readClauses({ bodyStart, lines }: ReadClausesInput): ParsedDocument['clauses'] {
  const clauses: { readonly id: string; readonly line: number; readonly source: string }[] = [];
  let inFence = false;

  for (let index = bodyStart; index < lines.length; index += 1) {
    const line = lines[index] ?? '';
    const trimmed = line.trimStart();

    if (CODE_FENCE.test(trimmed)) {
      inFence = !inFence;
    } else if (!inFence && line.startsWith(CLAUSE_HEADING)) {
      const clause = readOneClause({ index, lines });

      clauses.push(clause);
    }
  }

  return clauses;
}

/** Check `governs` globs and throw on the first problem. */
function verifyGoverns({ governs, path }: VerifyGovernsInput): void {
  const problems = listGovernsProblems({ governs });

  if (problems.length > 0) {
    throw buildSyncError({ problem: { message: problems[0] ?? 'invalid governs', path } });
  }
}

/** Validate parsed frontmatter name, description, and `governs` globs. */
function validateFrontmatter({ governs, path, scalars }: ValidateMetaInput): {
  readonly description: string;
  readonly name: string;
  readonly pack: Option.Option<string>;
} {
  const name = scalars.get('name') ?? '';
  const description = scalars.get('description') ?? '';

  if (!isValidName({ name })) {
    const message = `the contract name ${JSON.stringify(name)} is not lower-case kebab`;

    throw buildSyncError({ problem: { message, path } });
  }

  if (description.length === 0) {
    throw buildSyncError({ problem: { message: 'the contract has no description', path } });
  }

  verifyGoverns({ governs, path });

  const rawPack = scalars.get('pack');

  return { description, name, pack: Option.fromUndefinedOr(rawPack) };
}

/** Parse one contract document's frontmatter and clause headers. */
export function parseDocument({ path, text }: ParseDocumentInput): ParsedDocument {
  const lines = text.split('\n');
  const close = findFrontmatterClose({ lines, path });
  const { governs, scalars } = readFrontmatter({ close, lines });
  const meta = validateFrontmatter({ governs, path, scalars });
  const clauses = readClauses({ bodyStart: close + 1, lines });

  return { clauses, ...meta, governs };
}
