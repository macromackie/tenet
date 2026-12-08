import { Option } from 'effect';
import { buildEditError } from './edit-diagnostics.mts';
import { selectUniqueMatch } from './select-match.mts';
import { LEADING_WS_PATTERN, type SourceLine, splitSourceLines } from './split-source-lines.mts';
import type { MatchSpan, TextEdit } from './text-edit-error.mts';

const CRLF_LENGTH = 2;

type BlockMatch = MatchSpan & Readonly<{ findIndent: string; sourceIndent: string }>;
type NormalizedEdit = Readonly<{ find: string; replace: string }>;
type ComputeAdjustedIndentInput = Readonly<{ findIndent: string; lineIndent: string; sourceIndent: string }>;
type FormatIndentedLineInput = Readonly<{ findIndent: string; line: string; sourceIndent: string }>;

type FormatIndentedBlockInput = Readonly<{
  eol: string; findIndent: string; replaceText: string; sourceIndent: string;
}>;

type HasTrimmedBlockAtInput = Readonly<{
  findLines: readonly string[]; sourceLines: readonly SourceLine[]; startIndex: number;
}>;

type MatchBlockAtInput = Readonly<{
  findLines: readonly string[];
  firstNonEmptyOffset: number;
  shouldConsumeTrailingEol: boolean;
  sourceLines: readonly SourceLine[];
  startIndex: number;
}>;

type CollectBlockMatchesInput = Readonly<{
  findLines: readonly string[];
  shouldConsumeTrailingEol: boolean;
  sourceLines: readonly SourceLine[];
}>;

type BuildBlockMatchInput = Readonly<{
  anchorFind: string;
  anchorSource: SourceLine;
  first: SourceLine;
  last: SourceLine;
  shouldConsumeTrailingEol: boolean;
  startIndex: number;
}>;

type ApplyTrimmedBlockEditInput = Readonly<{
  current: string;
  edit: TextEdit;
  normalized: NormalizedEdit;
}>;

type ReplaceBlockMatchInput = Readonly<{
  current: string;
  match: BlockMatch;
  normalized: NormalizedEdit;
}>;

function readLeadingIndent(line: string): string {
  const match = LEADING_WS_PATTERN.exec(line);

  return match?.groups?.['indent'] ?? '';
}

function readFileEol(text: string): string {
  if (text.includes('\r\n')) {
    return '\r\n';
  }

  return '\n';
}

function stripOneTrailingEol(text: string): string {
  if (text.endsWith('\r\n')) {
    return text.slice(0, -CRLF_LENGTH);
  }

  if (text.endsWith('\n')) {
    return text.slice(0, -1);
  }

  return text;
}

function hasTrimmedBlockAt({ findLines, sourceLines, startIndex }: HasTrimmedBlockAtInput): boolean {
  for (let offset = 0; offset < findLines.length; offset += 1) {
    const sourceLine = sourceLines.at(startIndex + offset);
    const findLine = findLines.at(offset);

    if (sourceLine === undefined || findLine === undefined) {
      return false;
    }

    if (sourceLine.trimmed !== findLine.trim()) {
      return false;
    }
  }

  return true;
}

function buildBlockMatch({
  anchorFind,
  anchorSource,
  shouldConsumeTrailingEol,
  first,
  last,
  startIndex,
}: BuildBlockMatchInput): BlockMatch {
  const findIndent = readLeadingIndent(anchorFind);

  if (shouldConsumeTrailingEol) {
    return {
      end: last.end + last.eol.length,
      findIndent,
      line: startIndex + 1,
      sourceIndent: anchorSource.indent,
      start: first.start,
    };
  }

  return {
    end: last.end,
    findIndent,
    line: startIndex + 1,
    sourceIndent: anchorSource.indent,
    start: first.start,
  };
}

type BlockAnchors = Readonly<{
  anchorFind: string;
  anchorSource: SourceLine;
  first: SourceLine;
  last: SourceLine;
}>;

type ReadBlockAnchorsInput = Omit<MatchBlockAtInput, 'shouldConsumeTrailingEol'>;

function readBlockAnchors({
  findLines,
  firstNonEmptyOffset,
  sourceLines,
  startIndex,
}: ReadBlockAnchorsInput): Option.Option<BlockAnchors> {
  const rawFind = findLines.at(firstNonEmptyOffset);
  const rawAnchor = sourceLines.at(startIndex + firstNonEmptyOffset);
  const rawFirst = sourceLines.at(startIndex);
  const rawLast = sourceLines.at(startIndex + findLines.length - 1);
  const anchorFind = Option.fromUndefinedOr(rawFind);
  const anchorSource = Option.fromUndefinedOr(rawAnchor);
  const first = Option.fromUndefinedOr(rawFirst);
  const last = Option.fromUndefinedOr(rawLast);

  return Option.all({ anchorFind, anchorSource, first, last });
}

function matchBlockAt({
  shouldConsumeTrailingEol,
  findLines,
  firstNonEmptyOffset,
  sourceLines,
  startIndex,
}: MatchBlockAtInput): Option.Option<BlockMatch> {
  if (!hasTrimmedBlockAt({ findLines, sourceLines, startIndex })) {
    return Option.none();
  }

  const anchors = readBlockAnchors({ findLines, firstNonEmptyOffset, sourceLines, startIndex });

  return Option.map(anchors, (found) =>
    buildBlockMatch({ ...found, shouldConsumeTrailingEol, startIndex }),
  );
}

function collectBlockMatches({
  shouldConsumeTrailingEol,
  findLines,
  sourceLines,
}: CollectBlockMatchesInput): readonly BlockMatch[] {
  const firstNonEmptyOffset = findLines.findIndex((line) => line.trim().length > 0);

  if (firstNonEmptyOffset === -1 || findLines.length > sourceLines.length) {
    return [];
  }

  const matches: BlockMatch[] = [];
  const lastStart = sourceLines.length - findLines.length;

  for (let startIndex = 0; startIndex <= lastStart; startIndex += 1) {
    const hit = matchBlockAt({
      findLines,
      firstNonEmptyOffset,
      shouldConsumeTrailingEol,
      sourceLines,
      startIndex,
    });

    if (Option.isSome(hit)) {
      matches.push(hit.value);
    }
  }

  return matches;
}

function computeAdjustedIndent({ findIndent, lineIndent, sourceIndent }: ComputeAdjustedIndentInput): string {
  if (lineIndent.startsWith(findIndent)) {
    const relative = lineIndent.slice(findIndent.length);

    return `${sourceIndent}${relative}`;
  }

  if (findIndent.startsWith(lineIndent)) {
    const dedent = findIndent.length - lineIndent.length;
    const keepLength = Math.max(0, sourceIndent.length - dedent);

    return sourceIndent.slice(0, keepLength);
  }

  return sourceIndent;
}

function formatIndentedLine({ findIndent, line, sourceIndent }: FormatIndentedLineInput): string {
  if (line.trim().length === 0) {
    return '';
  }

  const lineIndent = readLeadingIndent(line);
  const rest = line.slice(lineIndent.length);
  const nextIndent = computeAdjustedIndent({ findIndent, lineIndent, sourceIndent });

  return `${nextIndent}${rest}`;
}

function formatIndentedBlock({
  eol,
  findIndent,
  replaceText,
  sourceIndent,
}: FormatIndentedBlockInput): string {
  if (replaceText.length === 0) {
    return '';
  }

  const normalized = replaceText.replaceAll('\r\n', '\n');
  const rawLines = normalized.split('\n');
  const adjusted = rawLines.map((line) => formatIndentedLine({ findIndent, line, sourceIndent }));

  return adjusted.join(eol);
}

function readReplaceBody(normalized: NormalizedEdit): string {
  if (normalized.find.endsWith('\n')) {
    return stripOneTrailingEol(normalized.replace);
  }

  return normalized.replace;
}

function replaceBlockMatch({ current, match, normalized }: ReplaceBlockMatchInput): string {
  const replaceText = readReplaceBody(normalized);
  const eol = readFileEol(current);

  const replacement = formatIndentedBlock({
    eol,
    findIndent: match.findIndent,
    replaceText,
    sourceIndent: match.sourceIndent,
  });

  const prefix = current.slice(0, match.start);
  const suffix = current.slice(match.end);

  return `${prefix}${replacement}${suffix}`;
}

/** Apply an edit whose lines match the text only after trimming, keeping the text's indentation. */
export function applyTrimmedBlockEdit({ current, edit, normalized }: ApplyTrimmedBlockEditInput): string {
  const stripped = stripOneTrailingEol(normalized.find);
  const findLines = stripped.replaceAll('\r\n', '\n').split('\n');
  const shouldConsumeTrailingEol = normalized.find.endsWith('\n') && normalized.replace.length === 0;
  const sourceLines = splitSourceLines(current);
  const matches = collectBlockMatches({ findLines, shouldConsumeTrailingEol, sourceLines });

  if (matches.length === 0) {
    throw buildEditError({ current, find: edit.find, kind: 'missing' });
  }

  const match = selectUniqueMatch({ current, edit, matches });

  return replaceBlockMatch({ current, match, normalized });
}
