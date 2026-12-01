import { applyTrimmedBlockEdit } from './reindent-block.mts';
import { selectUniqueMatch } from './select-match.mts';
import { type MatchSpan, type TextEdit, TextEditError } from './text-edit-error.mts';

type NormalizedEdit = Readonly<{ find: string; replace: string }>;
type NormalizeEditEolInput = Readonly<{ current: string; edit: TextEdit }>;
type CollectExactMatchesInput = Readonly<{ current: string; target: string }>;

/** Input of one edit on one text. */
type ApplyTextEditInput = Readonly<{ current: string; edit: TextEdit }>;

function convertToCrlf(text: string): string {
  const lf = text.replaceAll('\r\n', '\n');

  return lf.replaceAll('\n', '\r\n');
}

function normalizeEditEol({ current, edit }: NormalizeEditEolInput): NormalizedEdit {
  const sourceHasCrlf = current.includes('\r\n');

  if (current.includes(edit.find)) {
    if (sourceHasCrlf && edit.replace.includes('\n') && !edit.replace.includes('\r\n')) {
      return { find: edit.find, replace: convertToCrlf(edit.replace) };
    }

    return { find: edit.find, replace: edit.replace };
  }

  if (sourceHasCrlf && edit.find.includes('\n')) {
    return { find: convertToCrlf(edit.find), replace: convertToCrlf(edit.replace) };
  }

  if (!sourceHasCrlf && edit.find.includes('\r\n')) {
    return {
      find: edit.find.replaceAll('\r\n', '\n'),
      replace: edit.replace.replaceAll('\r\n', '\n'),
    };
  }

  return { find: edit.find, replace: edit.replace };
}

/** Input of `collectOffsets`: the text and the target it looks for, as for `collectExactMatches`. */
type CollectOffsetsInput = CollectExactMatchesInput;

function collectOffsets({ current, target }: CollectOffsetsInput): readonly number[] {
  const offsets: number[] = [];
  let cursor = current.indexOf(target);

  while (cursor !== -1) {
    offsets.push(cursor);

    cursor = current.indexOf(target, cursor + 1);
  }

  return offsets;
}

function collectExactMatches({ current, target }: CollectExactMatchesInput): readonly MatchSpan[] {
  const offsets = collectOffsets({ current, target });
  let line = 1;
  let counted = 0;

  return offsets.map((start) => {
    const skipped = current.slice(counted, start);

    line += skipped.split('\n').length - 1;
    counted = start;

    return { end: start + target.length, line, start };
  });
}

/** Apply one edit to a text: exact match first, then a match of trimmed lines, with CRLF and LF both handled. */
export function applyTextEdit({ current, edit }: ApplyTextEditInput): string {
  if (edit.find.length === 0) {
    throw new TextEditError({ message: 'find is empty' });
  }

  const normalized = normalizeEditEol({ current, edit });
  const exactMatches = collectExactMatches({ current, target: normalized.find });

  if (exactMatches.length > 0) {
    const match = selectUniqueMatch({ current, edit, matches: exactMatches });
    const prefix = current.slice(0, match.start);
    const suffix = current.slice(match.end);

    return `${prefix}${normalized.replace}${suffix}`;
  }

  return applyTrimmedBlockEdit({ current, edit, normalized });
}
