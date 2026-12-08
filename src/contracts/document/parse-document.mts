/** Parsing a `CONTRACT.md` file into its structured `Document` representation. */
import { Buffer } from 'node:buffer';
import { Option, Result } from 'effect';
import {
  attachHelp,
  attachLocation,
  type Clause,
  type ContractProblem,
  createProblem,
  deriveClauseId,
  sliceLines,
  type Source,
  splitLines,
  type TextLine,
} from '../vocabulary/index.mts';
import { checkSentence } from './check-sentence.mts';
import { DOCUMENT_BYTES } from './constants.mts';
import { findHeadings } from './find-headings.mts';
import { parseSourceLine } from './parse-source-line.mts';
import { readFrontmatter } from './read-frontmatter.mts';
import { readDocumentTitle } from './read-title.mts';
import type { Document, Heading } from './types.mts';

/** Input of `parseContractDocument`. */
type ParseContractDocumentInput = Readonly<{ path: string; text: string }>;

type ReadClausesInput = Readonly<{
  headings: readonly Heading[];
  lines: readonly TextLine[];
  path: string;
  text: string;
}>;

type ReadOneClauseInput = Readonly<{
  end: number;
  heading: Heading;
  lines: readonly TextLine[];
  path: string;
  text: string;
}>;

type LineNumberInput = Readonly<{ index: number; lines: readonly TextLine[] }>;
type FolderInput = Readonly<{ path: string }>;
type ConflictCheckInput = Readonly<{ lines: readonly TextLine[]; path: string }>;
type LineTextInput = Readonly<{ lineText: string }>;
type SourceSplit = Readonly<{ proseStart: number; source: Source }>;
type ReadSourceInput = Readonly<{ after: number; end: number; lines: readonly TextLine[] }>;
type SentenceProblemInput = Readonly<{ line: number; message: string; path: string }>;
type DuplicateProblemInput = Readonly<{ clause: Clause; path: string }>;
type CheckUniqueInput = Readonly<{ clauses: readonly Clause[]; path: string }>;

const SENTENCE_COLUMN = 4;
const FOLDER_OFFSET_FROM_END = -2;
const CONFLICT_MARKERS = ['<<<<<<<', '>>>>>>>'] as const;

function isConflictMarker({ lineText }: LineTextInput): boolean {
  return CONFLICT_MARKERS.some((marker) => lineText === marker || lineText.startsWith(`${marker} `));
}

function checkConflictMarkers({ lines, path }: ConflictCheckInput): Result.Result<void, ContractProblem> {
  const conflict = lines.find((line) => isConflictMarker({ lineText: line.text }));

  if (conflict === undefined) {
    return Result.void;
  }

  const base = createProblem({ message: 'the document has a git conflict marker', path });
  const column = Option.some(1);
  const located = attachLocation({ column, line: conflict.number, problem: base });
  const helped = attachHelp({ help: 'Resolve the merge conflict, then run the command again.', problem: located });

  return Result.fail(helped);
}

function readFolderName({ path }: FolderInput): Option.Option<string> {
  const parts = path.split('/');
  const folder = parts.at(FOLDER_OFFSET_FROM_END);

  if (folder === undefined || folder.length === 0) {
    return Option.none();
  }

  return Option.some(folder);
}

function readLineNumber({ index, lines }: LineNumberInput): number {
  const found = lines[index];

  if (found !== undefined) {
    return found.number;
  }

  return Math.max(lines.length, 1);
}

function readClauseSource({ after, end, lines }: ReadSourceInput): SourceSplit {
  for (let index = after; index < end; index += 1) {
    const candidate = lines[index];

    if (candidate === undefined || candidate.text.trim().length === 0) {
      continue;
    }

    const parsed = parseSourceLine({ line: candidate.text });

    if (Option.isSome(parsed)) {
      return { proseStart: index + 1, source: parsed.value };
    }

    break;
  }

  return { proseStart: after, source: { type: 'stated' } };
}

function buildSentenceProblem({ line, message, path }: SentenceProblemInput): ContractProblem {
  const base = createProblem({ message, path });
  const column = Option.some(SENTENCE_COLUMN);
  const located = attachLocation({ column, line, problem: base });

  return attachHelp({
    help: 'Write the clause as one plain sentence of at most 200 characters.',
    problem: located,
  });
}

function readOneClause({ end, heading, lines, path, text }: ReadOneClauseInput): Result.Result<Clause, ContractProblem> {
  const line = readLineNumber({ index: heading.index, lines });
  const sentence = heading.text;
  const checked = checkSentence({ sentence });

  if (Result.isFailure(checked)) {
    const problem = buildSentenceProblem({ line, message: checked.failure, path });

    return Result.fail(problem);
  }

  const split = readClauseSource({ after: heading.index + 1, end, lines });
  const prose = sliceLines({ from: split.proseStart, lines, text, to: end }).trim();
  const id = deriveClauseId({ sentence });

  return Result.succeed({ id, line, prose, sentence, source: split.source });
}

function buildDuplicateProblem({ clause, path }: DuplicateProblemInput): ContractProblem {
  const quoted = JSON.stringify(clause.id);
  const base = createProblem({ message: `two clauses have the id ${quoted}`, path });
  const column = Option.some(1);
  const located = attachLocation({ column, line: clause.line, problem: base });

  return attachHelp({ help: 'Reword one of the two sentences so their ids differ.', problem: located });
}

function checkUniqueClauseIds({ clauses, path }: CheckUniqueInput): Result.Result<readonly Clause[], ContractProblem> {
  const seenIds = new Set<string>();

  for (const clause of clauses) {
    if (seenIds.has(clause.id)) {
      const problem = buildDuplicateProblem({ clause, path });

      return Result.fail(problem);
    }

    seenIds.add(clause.id);
  }

  return Result.succeed(clauses);
}

function readClauses({ headings, lines, path, text }: ReadClausesInput): Result.Result<readonly Clause[], ContractProblem> {
  return Result.gen(function* () {
    const clauses: Clause[] = [];

    for (let position = 1; position < headings.length; position += 1) {
      const heading = headings[position];

      if (heading !== undefined) {
        const end = headings[position + 1]?.index ?? lines.length;
        const clause = yield* readOneClause({ end, heading, lines, path, text });

        clauses.push(clause);
      }
    }

    return yield* checkUniqueClauseIds({ clauses, path });
  });
}

/**
 * Parses a `CONTRACT.md` read from `path` (ending `<name>/CONTRACT.md`) into its structured `Document`.
 * Returns one located `ContractProblem` for any malformed document.
 */
export function parseContractDocument({ path, text }: ParseContractDocumentInput): Result.Result<Document, ContractProblem> {
  if (Buffer.byteLength(text, 'utf-8') > DOCUMENT_BYTES) {
    const problem = createProblem({ message: 'the document is larger than 64 KiB', path });

    return Result.fail(problem);
  }

  const lines = splitLines({ text });

  return Result.gen(function* () {
    yield* checkConflictMarkers({ lines, path });

    const folder = readFolderName({ path });
    const header = yield* readFrontmatter({ folder, lines, path, text });
    const headings = findHeadings({ from: header.body, lines });
    const titleResult = yield* readDocumentTitle({ body: header.body, headings, lines, path });
    const intro = sliceLines({ from: titleResult.title.index + 1, lines, text, to: titleResult.introEnd }).trim();
    const clauses = yield* readClauses({ headings, lines, path, text });

    return {
      clauses,
      description: header.frontmatter.description,
      governs: header.frontmatter.governs,
      intro,
      kind: header.frontmatter.kind,
      name: header.frontmatter.name,
      pack: header.frontmatter.pack,
      title: titleResult.title.text,
    };
  });
}
