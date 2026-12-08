/** Appending one answer item to the `## Answers` section of `assets/notes.md`. */
import { Option, Result } from 'effect';
import { findHeadings, type Heading } from '../../document/index.mts';
import {
  type ContractProblem,
  sliceLines,
  splitLines,
  type TextLine,
} from '../../vocabulary/index.mts';
import { checkNotes } from './check-notes.mts';

/** Input of `appendNoteAnswer`. */
type AppendNoteAnswerInput = Readonly<{
  item: string;
  notes: Option.Option<string>;
  path: string;
}>;

type AppendExistingInput = Readonly<{
  headings: readonly Heading[];
  item: string;
  lines: readonly TextLine[];
  position: number;
  text: string;
}>;

type InsertSectionInput = Readonly<{
  headings: readonly Heading[];
  item: string;
  lines: readonly TextLine[];
  text: string;
}>;

type LineOffsetInput = Readonly<{ index: number; lines: readonly TextLine[]; text: string }>;
type FormatSectionBodyInput = Readonly<{ body: string; hasNext: boolean; item: string }>;

type BuildEditedNotesInput = Readonly<{
  headings: readonly Heading[];
  item: string;
  lines: readonly TextLine[];
  text: string;
}>;

const SECTION_LEVEL = 2;

function readOffset({ index, lines, text }: LineOffsetInput): number {
  return lines[index]?.start ?? text.length;
}

type FormatSectionContentInput = Readonly<{ body: string; item: string }>;

function formatSectionContent({ body, item }: FormatSectionContentInput): string {
  if (body.length === 0) {
    return item;
  }

  return `${body}\n${item}`;
}

function formatSectionBody({ body, hasNext, item }: FormatSectionBodyInput): string {
  const content = formatSectionContent({ body, item });

  if (hasNext) {
    return `## Answers\n\n${content}\n\n`;
  }

  return `## Answers\n\n${content}\n`;
}

function appendToExistingSection({ headings, item, lines, position, text }: AppendExistingInput): string {
  const heading = headings[position]?.index ?? 0;
  const nextHeading = headings[position + 1];
  const end = nextHeading?.index ?? lines.length;
  const body = sliceLines({ from: heading + 1, lines, text, to: end }).trim();
  const section = formatSectionBody({ body, hasNext: nextHeading !== undefined, item });
  const startOffset = readOffset({ index: heading, lines, text });
  const endOffset = readOffset({ index: end, lines, text });

  return `${text.slice(0, startOffset)}${section}${text.slice(endOffset)}`;
}

function insertAnswersSection({ headings, item, lines, text }: InsertSectionInput): string {
  const learned = headings.find((heading) => heading.text === 'Learned');
  const section = `## Answers\n\n${item}\n`;

  if (learned !== undefined) {
    const at = readOffset({ index: learned.index, lines, text });

    return `${text.slice(0, at)}${section}\n${text.slice(at)}`;
  }

  if (text.trim().length === 0) {
    return section;
  }

  return `${text.trimEnd()}\n\n${section}`;
}

function buildEditedNotes({ headings, item, lines, text }: BuildEditedNotesInput): string {
  const position = headings.findIndex((heading) => heading.text === 'Answers');

  if (position === -1) {
    return insertAnswersSection({ headings, item, lines, text });
  }

  return appendToExistingSection({ headings, item, lines, position, text });
}

/**
 * Appends `item` to `## Answers` in `notes`, creating the file or inserting the section between `## Scope` and
 * `## Learned`. Leaves other sections byte-for-byte intact and validates the resulting notes.
 */
export function appendNoteAnswer({
  item,
  notes,
  path,
}: AppendNoteAnswerInput): Result.Result<string, ContractProblem> {
  const text = Option.getOrElse(notes, () => '');
  const lines = splitLines({ text });
  const headings = findHeadings({ from: 0, lines }).filter((heading) => heading.level === SECTION_LEVEL);
  const edited = buildEditedNotes({ headings, item, lines, text });
  const checked = checkNotes({ path, text: edited });

  if (Result.isFailure(checked)) {
    return Result.fail(checked.failure);
  }

  return Result.succeed(edited);
}
