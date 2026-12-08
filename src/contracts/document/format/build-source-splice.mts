/** Building a text splice that inserts, updates, or removes a clause's source line. */
import { Option } from 'effect';
import type { Source } from '../../vocabulary/index.mts';
import { parseSourceLine } from '../parse-source-line.mts';
import { renderSourceLine } from '../render-source-line.mts';
import type { DocumentLayout, TextSplice } from '../types.mts';

/** Input of `buildSourceSplice`. */
type BuildSourceSpliceInput = Readonly<{
  end: number;
  heading: number;
  layout: DocumentLayout;
  source: Source;
}>;

type FindFirstContentInput = Readonly<{ end: number; heading: number; layout: DocumentLayout }>;

type InsertSourceInput = Readonly<{
  first: Option.Option<number>;
  heading: number;
  layout: DocumentLayout;
  line: string;
}>;

type RemoveSourceInput = Readonly<{ index: number; layout: DocumentLayout }>;
type LineStartInput = Readonly<{ index: number; layout: DocumentLayout }>;
type InsertAtEndInput = Readonly<{ heading: number; layout: DocumentLayout; line: string }>;
type ReplaceLineInput = Readonly<{ index: number; layout: DocumentLayout; line: string }>;
type ChooseTargetInput = Readonly<{ end: number; first: Option.Option<number>; lineCount: number }>;

function findLineStart({ index, layout }: LineStartInput): number {
  return layout.lines[index]?.start ?? layout.text.length;
}

function findFirstContent({ end, heading, layout }: FindFirstContentInput): Option.Option<number> {
  for (let index = heading + 1; index < end; index += 1) {
    const candidate = layout.lines[index];

    if (candidate !== undefined && candidate.text.trim().length > 0) {
      return Option.some(index);
    }
  }

  return Option.none();
}

function readStopAfterRemoval({ index, layout }: RemoveSourceInput): number {
  const next = index + 1;
  const nextLine = layout.lines[next];

  if (nextLine?.text.trim().length === 0) {
    return next + 1;
  }

  return next;
}

function buildRemoveSplice({ index, layout }: RemoveSourceInput): TextSplice {
  const stop = readStopAfterRemoval({ index, layout });
  const start = findLineStart({ index, layout });
  const end = findLineStart({ index: stop, layout });

  return { end, start, text: '' };
}

function buildInsertAtEnd({ heading, layout, line }: InsertAtEndInput): TextSplice {
  const { newline, text } = layout;
  const at = text.length;

  if (layout.lines.length === heading + 1) {
    if (text.endsWith('\n')) {
      return { end: at, start: at, text: `${newline}${line}${newline}` };
    }

    return { end: at, start: at, text: `${newline}${newline}${line}${newline}` };
  }

  return { end: at, start: at, text: `${line}${newline}` };
}

function buildInsertSplice({ first, heading, layout, line }: InsertSourceInput): TextSplice {
  if (Option.isNone(first)) {
    return buildInsertAtEnd({ heading, layout, line });
  }

  const index = first.value;
  const at = findLineStart({ index, layout });
  const { newline } = layout;

  if (index === heading + 1) {
    return { end: at, start: at, text: `${newline}${line}${newline}${newline}` };
  }

  return { end: at, start: at, text: `${line}${newline}${newline}` };
}

function buildReplaceSplice({ index, layout, line }: ReplaceLineInput): TextSplice {
  const found = layout.lines[index];
  const start = found?.start ?? layout.text.length;
  const end = start + (found?.text.length ?? 0);

  return { end, start, text: line };
}

function chooseInsertTarget({ end, first, lineCount }: ChooseTargetInput): Option.Option<number> {
  if (Option.isSome(first)) {
    return first;
  }

  if (end < lineCount) {
    return Option.some(end);
  }

  return Option.none();
}

type FindNamedSourceInput = Readonly<{ first: Option.Option<number>; layout: DocumentLayout }>;

function findNamedSourceIndex({ first, layout }: FindNamedSourceInput): Option.Option<number> {
  return Option.filter(first, (index) => {
    const lineText = layout.lines[index]?.text ?? '';
    const parsed = parseSourceLine({ line: lineText });

    return Option.isSome(parsed);
  });
}

type EditNamedInput = Readonly<{ index: number; layout: DocumentLayout; rendered: Option.Option<string> }>;

function editNamedSource({ index, layout, rendered }: EditNamedInput): Option.Option<TextSplice> {
  if (Option.isSome(rendered)) {
    const replaced = buildReplaceSplice({ index, layout, line: rendered.value });

    return Option.some(replaced);
  }

  const removed = buildRemoveSplice({ index, layout });

  return Option.some(removed);
}

/** Computes the optional text splice that makes the clause at `heading` have `source`. */
export function buildSourceSplice({ end, heading, layout, source }: BuildSourceSpliceInput): Option.Option<TextSplice> {
  const first = findFirstContent({ end, heading, layout });
  const named = findNamedSourceIndex({ first, layout });
  const rendered = renderSourceLine({ source });

  if (Option.isSome(named)) {
    return editNamedSource({ index: named.value, layout, rendered });
  }

  if (Option.isNone(rendered)) {
    return Option.none();
  }

  const target = chooseInsertTarget({ end, first, lineCount: layout.lines.length });
  const inserted = buildInsertSplice({ first: target, heading, layout, line: rendered.value });

  return Option.some(inserted);
}
