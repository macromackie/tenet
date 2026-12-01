/** Files an exception sentence under `## Scope` in a contract's notes. */

import { Option } from 'effect';
import { SCOPE_HEADING } from './constants.mts';

/** Input of `addScopeLine`. `notes` is the notes text today, or none when the contract has no notes. */
type AddScopeLineInput = { readonly notes: Option.Option<string>; readonly sentence: string };

type AppendSectionInput = { readonly line: string; readonly text: string };

type ReadSectionLengthInput = { readonly tail: readonly string[] };

type InsertLineInput = { readonly at: number; readonly line: string; readonly lines: readonly string[] };

const TOP_HEADING = /^#{1,2} /v;

/** A new `## Scope` section after the rest. */
function appendSection({ line, text }: AppendSectionInput): string {
  const parts = [text, `${SCOPE_HEADING}\n\n${line}`].filter((part) => part !== '');

  return `${parts.join('\n\n')}\n`;
}

/** The number of lines after the heading up to the next heading of level one or two. */
function readSectionLength({ tail }: ReadSectionLengthInput): number {
  const found = tail.findIndex((each) => TOP_HEADING.test(each));

  if (found === -1) {
    return tail.length;
  }

  return found;
}

/** Puts the line after the last non-blank line of the section whose heading is at `at`. */
function insertLine({ at, line, lines }: InsertLineInput): string {
  const tail = lines.slice(at + 1);
  const end = at + 1 + readSectionLength({ tail });
  const last = at + lines.slice(at, end).findLastIndex((each) => each.trim() !== '');
  const before = lines.slice(0, last + 1);
  const after = lines.slice(last + 1);

  if (last === at) {
    return `${[...before, '', line, ...after].join('\n')}\n`;
  }

  return `${[...before, line, ...after].join('\n')}\n`;
}

/**
 * Returns the notes with `- <sentence>` as the last line of the `## Scope` section, which is added at the end when
 * there is none. The sentence is kept byte for byte, and every other line is kept as it was.
 */
export function addScopeLine({ notes, sentence }: AddScopeLineInput): string {
  const text = Option.getOrElse(notes, () => '').trimEnd();
  const line = `- ${sentence}`;
  const lines = text.split('\n');
  const at = lines.indexOf(SCOPE_HEADING);

  if (at === -1) {
    return appendSection({ line, text });
  }

  return insertLine({ at, line, lines });
}
