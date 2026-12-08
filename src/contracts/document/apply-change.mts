/** Applying pure byte-preserving edits (`ContractChange`) to a `CONTRACT.md` document. */
import { Option, Result } from 'effect';
import {
  attachHelp,
  type ContractChange,
  type ContractProblem,
  createProblem,
  type DraftClause,
  type Source,
} from '../vocabulary/index.mts';
import { findFrontmatterClose } from './find-frontmatter-close.mts';
import { findFrontmatterKeyLine } from './find-frontmatter-key-line.mts';
import { applySplices, buildSourceSplice, detectNewline, renderClause, renderGoverns } from './format/index.mts';
import { parseContractDocument } from './parse-document.mts';
import { readDocumentLayout } from './read-layout.mts';
import { renderContractDocument } from './render-document.mts';
import type { DocumentLayout, LineEnding, ReplaceClause, TextSplice } from './types.mts';

/** Input of `applyContractChange`. */
type ApplyContractChangeInput = Readonly<{
  change: ContractChange;
  path: string;
  text: Option.Option<string>;
}>;

type SectionBounds = Readonly<{ end: number; heading: number }>;
type CheckSourceInput = Readonly<{ path: string; source: Source }>;
type LineStartInput = Readonly<{ index: number; layout: DocumentLayout }>;
type FindSectionInput = Readonly<{ id: string; layout: DocumentLayout; path: string }>;
type AddClauseInput = Readonly<{ draft: DraftClause; path: string; text: string }>;
type DropClauseInput = Readonly<{ id: string; path: string; text: string }>;
type ReplaceClauseInput = Readonly<{ path: string; replace: ReplaceClause; text: string }>;
type SetGovernsInput = Readonly<{ globs: readonly string[]; path: string; text: string }>;
type SameListInput = Readonly<{ left: readonly string[]; right: readonly string[] }>;
type GovernsIndentInput = Readonly<{ keyIndex: number; layout: DocumentLayout }>;
type GovernsEndInput = Readonly<{ close: number; keyIndex: number; layout: DocumentLayout }>;
type ExistingChangeInput = Readonly<{ change: ContractChange; path: string; text: string }>;
type MissingChangeInput = Readonly<{ change: ContractChange; path: string }>;
type EnsureTrailingBlankInput = Readonly<{ newline: LineEnding; text: string }>;
type BuildGovernsSpliceInput = Readonly<{ globs: readonly string[]; layout: DocumentLayout }>;

function checkSource({ path, source }: CheckSourceInput): Result.Result<void, ContractProblem> {
  if (source.type === 'stated') {
    const hasBy = source.by !== undefined;
    const hasOn = source.on !== undefined;

    if (hasBy !== hasOn) {
      const problem = createProblem({ message: 'a stated source needs both `by` and `on`, or neither', path });

      return Result.fail(problem);
    }
  }

  return Result.void;
}

function findLineStart({ index, layout }: LineStartInput): number {
  return layout.lines[index]?.start ?? layout.text.length;
}

function findSection({ id, layout, path }: FindSectionInput): Result.Result<SectionBounds, ContractProblem> {
  const clause = layout.document.clauses.find((item) => item.id === id);

  if (clause === undefined) {
    const quoted = JSON.stringify(id);
    const problem = createProblem({ message: `the contract has no clause with the id ${quoted}`, path });

    return Result.fail(problem);
  }

  const heading = clause.line - 1;
  const next = layout.headings.find((item) => item.index > heading);
  const end = next?.index ?? layout.lines.length;

  return Result.succeed({ end, heading });
}

function ensureTrailingNewline({ newline, text }: EnsureTrailingBlankInput): string {
  if (text.length > 0 && !text.endsWith('\n')) {
    return `${text}${newline}`;
  }

  return text;
}

function ensureTrailingBlank({ newline, text }: EnsureTrailingBlankInput): string {
  const withLineBreak = ensureTrailingNewline({ newline, text });

  if (!withLineBreak.endsWith('\n\n') && !withLineBreak.endsWith('\n\r\n')) {
    return `${withLineBreak}${newline}`;
  }

  return withLineBreak;
}

function applyAddClause({ draft, path, text }: AddClauseInput): Result.Result<string, ContractProblem> {
  const sourceCheck = checkSource({ path, source: draft.source });

  if (Result.isFailure(sourceCheck)) {
    return Result.fail(sourceCheck.failure);
  }

  const newline = detectNewline({ text });
  const prefix = ensureTrailingBlank({ newline, text });
  const clauseText = renderClause({ clause: draft, newline });

  return Result.succeed(`${prefix}${clauseText}`);
}

function applyDropClause({ id, path, text }: DropClauseInput): Result.Result<string, ContractProblem> {
  return Result.gen(function* () {
    const layout = yield* readDocumentLayout({ path, text });
    const bounds = yield* findSection({ id, layout, path });
    const start = findLineStart({ index: bounds.heading, layout });

    if (bounds.end < layout.lines.length) {
      const end = findLineStart({ index: bounds.end, layout });
      const splice: TextSplice = { end, start, text: '' };

      return applySplices({ splices: [splice], text });
    }

    const kept = text.slice(0, start).trimEnd();

    return `${kept}${layout.newline}`;
  });
}

function applyReplaceClause({ path, replace, text }: ReplaceClauseInput): Result.Result<string, ContractProblem> {
  return Result.gen(function* () {
    yield* checkSource({ path, source: replace.source });

    const layout = yield* readDocumentLayout({ path, text });
    const bounds = yield* findSection({ id: replace.id, layout, path });
    const line = layout.lines[bounds.heading];
    const start = line?.start ?? layout.text.length;
    const end = start + (line?.text.length ?? 0);
    const headingSplice: TextSplice = { end, start, text: `## ${replace.sentence}` };
    const sourceSplice = buildSourceSplice({ end: bounds.end, heading: bounds.heading, layout, source: replace.source });
    const splices = [headingSplice, ...Option.toArray(sourceSplice)];

    return applySplices({ splices, text });
  });
}

function isSameList({ left, right }: SameListInput): boolean {
  if (left.length !== right.length) {
    return false;
  }

  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) {
      return false;
    }
  }

  return true;
}

function readGovernsIndent({ keyIndex, layout }: GovernsIndentInput): Option.Option<string> {
  const keyLine = layout.lines[keyIndex]?.text ?? '';

  if (keyLine.trimEnd() !== 'governs:') {
    return Option.none();
  }

  const nextLine = layout.lines[keyIndex + 1];

  if (nextLine === undefined) {
    return Option.none();
  }

  const trimmed = nextLine.text.replace(/^[ \t\-]+/v, '');
  const width = nextLine.text.length - trimmed.length;
  const indent = nextLine.text.slice(0, width);

  return Option.some(indent);
}

function findGovernsEnd({ close, keyIndex, layout }: GovernsEndInput): number {
  for (let index = keyIndex + 1; index < close; index += 1) {
    const lineText = layout.lines[index]?.text ?? '';
    const isContinuation = lineText.startsWith(' ') || lineText.startsWith('\t') || lineText.startsWith('-');

    if (!isContinuation) {
      return index;
    }
  }

  return close;
}

function buildGovernsSplice({ globs, layout }: BuildGovernsSpliceInput): TextSplice {
  const closeOption = findFrontmatterClose({ lines: layout.lines });
  const close = Option.getOrElse(closeOption, () => 0);
  const keyIndex = findFrontmatterKeyLine({ close, key: 'governs', lines: layout.lines }) - 1;
  const valueEnd = findGovernsEnd({ close, keyIndex, layout });
  const indent = readGovernsIndent({ keyIndex, layout });
  const rendered = renderGoverns({ globs, indent, newline: layout.newline });
  const start = findLineStart({ index: keyIndex, layout });
  const end = findLineStart({ index: valueEnd, layout });

  return { end, start, text: rendered };
}

function applySetGoverns({ globs, path, text }: SetGovernsInput): Result.Result<string, ContractProblem> {
  return Result.gen(function* () {
    const layout = yield* readDocumentLayout({ path, text });

    if (isSameList({ left: layout.document.governs, right: globs })) {
      return text;
    }

    const splice = buildGovernsSplice({ globs, layout });

    return applySplices({ splices: [splice], text });
  });
}

type PathOnlyInput = Readonly<{ path: string }>;

function failAlreadyExists({ path }: PathOnlyInput): Result.Result<string, ContractProblem> {
  const base = createProblem({ message: 'the contract already exists', path });
  const helped = attachHelp({ help: 'Edit the existing contract instead of creating it again.', problem: base });

  return Result.fail(helped);
}

function applyToExisting({ change, path, text }: ExistingChangeInput): Result.Result<string, ContractProblem> {
  if ('create' in change) {
    return failAlreadyExists({ path });
  }

  if ('add_clause' in change) {
    return applyAddClause({ draft: change.add_clause, path, text });
  }

  if ('drop_clause' in change) {
    return applyDropClause({ id: change.drop_clause.id, path, text });
  }

  if ('replace_clause' in change) {
    return applyReplaceClause({ path, replace: change.replace_clause, text });
  }

  return applySetGoverns({ globs: change.set_governs.governs, path, text });
}

function applyToMissing({ change, path }: MissingChangeInput): Result.Result<string, ContractProblem> {
  if ('create' in change) {
    const rendered = renderContractDocument({ create: change.create });

    return Result.succeed(rendered);
  }

  const problem = createProblem({ message: 'the contract does not exist', path });

  return Result.fail(problem);
}

function applyRawChange({ change, path, text }: ApplyContractChangeInput): Result.Result<string, ContractProblem> {
  if (Option.isNone(text)) {
    return applyToMissing({ change, path });
  }

  return applyToExisting({ change, path, text: text.value });
}

/**
 * Applies one pure `ContractChange` to `text` at `path` (or `Option.none()` when creating a new file),
 * then re-parses the resulting document so any malformed edit is refused with a located `ContractProblem`.
 */
export function applyContractChange({
  change,
  path,
  text,
}: ApplyContractChangeInput): Result.Result<string, ContractProblem> {
  return Result.gen(function* () {
    const edited = yield* applyRawChange({ change, path, text });

    yield* parseContractDocument({ path, text: edited });

    return edited;
  });
}
