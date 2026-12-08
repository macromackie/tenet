/** Reading and validating the single first-level `# Title` heading of a `CONTRACT.md`. */
import { Result } from 'effect';
import {
  type ContractProblem,
  createProblem,
  type TextLine,
} from '../vocabulary/index.mts';
import { TITLE_LEVEL } from './constants.mts';
import type { Heading } from './types.mts';

/** Input of `readDocumentTitle`. */
type ReadDocumentTitleInput = Readonly<{
  body: number;
  headings: readonly Heading[];
  lines: readonly TextLine[];
  path: string;
}>;

/** Validated title heading and the 0-based line index where the introduction ends. */
type TitleOutcome = Readonly<{ introEnd: number; title: Heading }>;

type LineNumberInput = Readonly<{ index: number; lines: readonly TextLine[] }>;
type BuildProblemInput = Readonly<{ help: string; line: number; message: string; path: string }>;
type CheckSecondTitleInput = Readonly<{ headings: readonly Heading[]; lines: readonly TextLine[]; path: string }>;
type CheckStrayInput = Readonly<{ body: number; firstHeadingIndex: number; lines: readonly TextLine[]; path: string }>;

function readLineNumber({ index, lines }: LineNumberInput): number {
  const found = lines[index];

  if (found !== undefined) {
    return found.number;
  }

  return Math.max(lines.length, 1);
}

function buildTitleProblem({ help, line, message, path }: BuildProblemInput): ContractProblem {
  return createProblem({ column: 1, help, line, message, path });
}

function checkStrayBeforeTitle({ body, firstHeadingIndex, lines, path }: CheckStrayInput): Result.Result<void, ContractProblem> {
  const stray = lines.slice(body, firstHeadingIndex).find((line) => line.text.trim().length > 0);

  if (stray === undefined) {
    return Result.void;
  }

  const problem = buildTitleProblem({
    help: 'Start the body with one first-level heading, the title.',
    line: stray.number,
    message: 'text comes before the title',
    path,
  });

  return Result.fail(problem);
}

function checkSecondTitle({ headings, lines, path }: CheckSecondTitleInput): Result.Result<void, ContractProblem> {
  const second = headings.slice(1).find((heading) => heading.level === TITLE_LEVEL);

  if (second === undefined) {
    return Result.void;
  }

  const line = readLineNumber({ index: second.index, lines });

  const problem = buildTitleProblem({
    help: 'Keep one title; make other headings `##` clauses or `###` prose.',
    line,
    message: 'the document has a second first-level heading',
    path,
  });

  return Result.fail(problem);
}

function readFirstTitle({ body, headings, lines, path }: ReadDocumentTitleInput): Result.Result<Heading, ContractProblem> {
  const first = headings[0];

  if (first?.level === TITLE_LEVEL && first.text.length > 0) {
    return Result.succeed(first);
  }

  const lineIndex = first?.index ?? body;
  const line = readLineNumber({ index: lineIndex, lines });

  const problem = buildTitleProblem({
    help: 'Add a title such as `# Refunds` after the frontmatter.',
    line,
    message: 'the document has no first-level title',
    path,
  });

  return Result.fail(problem);
}

/** Validates that the body begins with exactly one first-level `# Title` heading and returns its intro end index. */
export function readDocumentTitle({
  body,
  headings,
  lines,
  path,
}: ReadDocumentTitleInput): Result.Result<TitleOutcome, ContractProblem> {
  return Result.gen(function* () {
    const firstHeadingIndex = headings[0]?.index ?? lines.length;

    yield* checkStrayBeforeTitle({ body, firstHeadingIndex, lines, path });

    const title = yield* readFirstTitle({ body, headings, lines, path });

    yield* checkSecondTitle({ headings, lines, path });

    const introEnd = headings[1]?.index ?? lines.length;

    return { introEnd, title };
  });
}
