/** Reading a contract document's line layout, headings, and detected line ending. */
import { Option, Result } from 'effect';
import { type ContractProblem, splitLines } from '../vocabulary/index.mts';
import { findFrontmatterClose } from './find-frontmatter-close.mts';
import { findHeadings } from './find-headings.mts';
import { detectNewline } from './format/index.mts';
import { parseContractDocument } from './parse-document.mts';
import type { DocumentLayout } from './types.mts';

/** Input of `readDocumentLayout`. */
type ReadDocumentLayoutInput = Readonly<{ path: string; text: string }>;

/** Parses `text` at `path` and computes its line table, headings, and line ending. */
export function readDocumentLayout({
  path,
  text,
}: ReadDocumentLayoutInput): Result.Result<DocumentLayout, ContractProblem> {
  const parsed = parseContractDocument({ path, text });

  if (Result.isFailure(parsed)) {
    return Result.fail(parsed.failure);
  }

  const lines = splitLines({ text });
  const close = findFrontmatterClose({ lines });
  const bodyOption = Option.map(close, (index) => index + 1);
  const body = Option.getOrElse(bodyOption, () => 0);
  const headings = findHeadings({ from: body, lines });
  const newline = detectNewline({ text });

  return Result.succeed({ document: parsed.success, headings, lines, newline, text });
}
