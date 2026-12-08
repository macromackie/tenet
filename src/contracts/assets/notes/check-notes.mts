/** Validating `assets/notes.md` size limit (16 KiB) and ordered section headings (`Scope`, `Answers`, `Learned`). */
import { Buffer } from 'node:buffer';
import { Result } from 'effect';
import { findHeadings, type Heading } from '../../document/index.mts';
import {
  type ContractProblem,
  createProblem,
  splitLines,
  type TextLine,
} from '../../vocabulary/index.mts';
import { NOTES_BYTES, NOTES_SECTIONS } from '../constants.mts';

/** Input of `checkNotes`. */
type CheckNotesInput = Readonly<{ path: string; text: string }>;

type FindOrderInput = Readonly<{ name: string }>;

type CheckHeadingOrderInput = Readonly<{
  heading: Heading;
  lastOrder: number;
  lines: readonly TextLine[];
  path: string;
}>;

const SECTION_LEVEL = 2;

function findSectionOrder({ name }: FindOrderInput): number {
  const names: readonly string[] = NOTES_SECTIONS;

  return names.indexOf(name);
}

function checkHeadingOrder({
  heading,
  lastOrder,
  lines,
  path,
}: CheckHeadingOrderInput): Result.Result<number, ContractProblem> {
  const line = lines[heading.index]?.number ?? 1;
  const order = findSectionOrder({ name: heading.text });
  const quoted = JSON.stringify(heading.text);

  if (order === -1) {
    const problem = createProblem({
      column: 1,
      help: 'Use only `## Scope`, `## Answers` and `## Learned`.',
      line,
      message: `the notes have an unknown section ${quoted}`,
      path,
    });

    return Result.fail(problem);
  }

  if (order <= lastOrder) {
    const problem = createProblem({
      column: 1,
      help: 'Keep `## Scope`, `## Answers` and `## Learned` once each, in that order.',
      line,
      message: `the section ${quoted} is out of order`,
      path,
    });

    return Result.fail(problem);
  }

  return Result.succeed(order);
}

type CheckSectionsInput = Readonly<{ headings: readonly Heading[]; lines: readonly TextLine[]; path: string }>;

function checkSectionsInOrder({ headings, lines, path }: CheckSectionsInput): Result.Result<void, ContractProblem> {
  let lastOrder = -1;

  for (const heading of headings) {
    const checked = checkHeadingOrder({ heading, lastOrder, lines, path });

    if (Result.isFailure(checked)) {
      return Result.fail(checked.failure);
    }

    lastOrder = checked.success;
  }

  return Result.void;
}

/** Checks that `notes.md` is at most 16 KiB and uses only `## Scope`, `## Answers`, and `## Learned` in order. */
export function checkNotes({ path, text }: CheckNotesInput): Result.Result<void, ContractProblem> {
  if (Buffer.byteLength(text, 'utf-8') > NOTES_BYTES) {
    const problem = createProblem({
      help: 'Shorten `## Learned`; the keeper may rewrite it.',
      message: 'the notes are larger than 16 KiB',
      path,
    });

    return Result.fail(problem);
  }

  const lines = splitLines({ text });
  const headings = findHeadings({ from: 0, lines }).filter((heading) => heading.level === SECTION_LEVEL);

  return checkSectionsInOrder({ headings, lines, path });
}
