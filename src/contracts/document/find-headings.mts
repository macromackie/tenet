/** Finding first- and second-level Markdown headings outside fenced code blocks. */
import { Option } from 'effect';
import type { TextLine } from '../vocabulary/index.mts';
import { CLAUSE_LEVEL, TITLE_LEVEL } from './constants.mts';
import type { Heading, HeadingLevel } from './types.mts';

/** Input of `findHeadings`. */
type FindHeadingsInput = Readonly<{ from: number; lines: readonly TextLine[] }>;

type Fence = Readonly<{ character: '`' | '~'; width: number }>;
type TextInput = Readonly<{ text: string }>;
type CheckFenceCloseInput = Readonly<{ open: Fence; text: string }>;
type ParsedHeading = Readonly<{ level: HeadingLevel; text: string }>;
type MarksInput = Readonly<{ marks: string }>;

const MAX_FENCE_INDENT = 3;
const MIN_FENCE_WIDTH = 3;
const FENCE_OPEN_PATTERN = /^(?<indent> *)(?<marks>`{3,}|~{3,})/v;

function readFenceCharacter({ marks }: MarksInput): '`' | '~' {
  if (marks.startsWith('`')) {
    return '`';
  }

  return '~';
}

function parseFenceOpen({ text }: TextInput): Option.Option<Fence> {
  const matched = FENCE_OPEN_PATTERN.exec(text);
  const indent = matched?.groups?.['indent'];
  const marks = matched?.groups?.['marks'];

  if (indent === undefined || marks === undefined || indent.length > MAX_FENCE_INDENT) {
    return Option.none();
  }

  const character = readFenceCharacter({ marks });

  return Option.some({ character, width: marks.length });
}

function isFenceClose({ open, text }: CheckFenceCloseInput): boolean {
  const trimmed = text.trim();
  const minWidth = Math.max(open.width, MIN_FENCE_WIDTH);

  if (trimmed.length < minWidth) {
    return false;
  }

  for (const character of trimmed) {
    if (character !== open.character) {
      return false;
    }
  }

  return true;
}

type HeadingBoundaryInput = Readonly<{ rest: string }>;

function isHeadingBoundary({ rest }: HeadingBoundaryInput): boolean {
  return rest.length === 0 || rest.startsWith(' ') || rest.startsWith('\t');
}

type BuildHeadingInput = Readonly<{ level: HeadingLevel; rest: string }>;

function buildHeading({ level, rest }: BuildHeadingInput): Option.Option<ParsedHeading> {
  if (!isHeadingBoundary({ rest })) {
    return Option.none();
  }

  const headingText = rest.trim();

  return Option.some({ level, text: headingText });
}

function parseHeading({ text }: TextInput): Option.Option<ParsedHeading> {
  if (text.startsWith('##')) {
    const rest = text.slice(CLAUSE_LEVEL);

    return buildHeading({ level: CLAUSE_LEVEL, rest });
  }

  if (text.startsWith('#')) {
    const rest = text.slice(TITLE_LEVEL);

    return buildHeading({ level: TITLE_LEVEL, rest });
  }

  return Option.none();
}

type StepHeadingResult = Readonly<{ fence: Option.Option<Fence>; heading: Option.Option<Heading> }>;
type StepHeadingInput = Readonly<{ fence: Option.Option<Fence>; index: number; lineText: string }>;

function advanceHeadingScan({ fence, index, lineText }: StepHeadingInput): StepHeadingResult {
  if (Option.isSome(fence)) {
    if (isFenceClose({ open: fence.value, text: lineText })) {
      return { fence: Option.none(), heading: Option.none() };
    }

    return { fence, heading: Option.none() };
  }

  const opened = parseFenceOpen({ text: lineText });

  if (Option.isSome(opened)) {
    return { fence: opened, heading: Option.none() };
  }

  const found = parseHeading({ text: lineText });
  const heading = Option.map(found, (item): Heading => ({ index, level: item.level, text: item.text }));

  return { fence: Option.none(), heading };
}

/** Finds every first- and second-level heading from line index `from` onward, ignoring fenced code blocks. */
export function findHeadings({ from, lines }: FindHeadingsInput): readonly Heading[] {
  const headings: Heading[] = [];
  let fence: Option.Option<Fence> = Option.none();

  for (let index = from; index < lines.length; index += 1) {
    const lineText = lines[index]?.text ?? '';
    const { fence: nextFence, heading } = advanceHeadingScan({ fence, index, lineText });

    fence = nextFence;

    if (Option.isSome(heading)) {
      headings.push(heading.value);
    }
  }

  return headings;
}
