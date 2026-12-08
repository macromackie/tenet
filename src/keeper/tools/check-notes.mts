/** The rules a keeper's new `notes.md` must keep, as the contract format defines them. */
import { Option } from 'effect';
import { ToolError } from '../../agent/index.mts';

/** `notes.md` stays under this many bytes. */
const MAX_NOTES_BYTES = 16_384;

/** The three sections of `notes.md`, in the order they must come. */
const SECTIONS = ['Scope', 'Answers', 'Learned'] as const;

const SECTION_HEADING = /^## (?<name>.*?)\s*$/v;
const LEARNED_HEADING = /^## Learned\s*$/mv;

/** Input of `checkNotes`. `current` is the text of `notes.md` now, empty when there is none. */
type CheckNotesInput = { readonly content: string; readonly current: string };

type ReadBeforeLearnedInput = { readonly text: string };

/** The text before the `## Learned` heading, which only the CLI and the lead write. */
function readBeforeLearned({ text }: ReadBeforeLearnedInput): string {
  const found = LEARNED_HEADING.exec(text);

  return text.slice(0, found?.index ?? text.length).trimEnd();
}

type ReadHeadingsInput = { readonly content: string };

/** The names of the second-level headings, in order. */
function readHeadings({ content }: ReadHeadingsInput): readonly string[] {
  const lines = content.split('\n');

  return lines.flatMap((line) => {
    const name = SECTION_HEADING.exec(line)?.groups?.['name'];
    const found = Option.fromUndefinedOr(name);

    return Option.toArray(found);
  });
}

/** Input of `isInOrder`: the notes text, as for `readHeadings`. */
type IsInOrderInput = ReadHeadingsInput;

/** The headings are known sections, each once, in the order of `SECTIONS`. */
function isInOrder({ content }: IsInOrderInput): boolean {
  const names = readHeadings({ content });
  const expected = SECTIONS.filter((section) => names.includes(section));

  return names.join('\n') === expected.join('\n');
}

/**
 * Throws a tool error the keeper can act on unless `content` is under 16 KiB, has only `## Scope`, `## Answers` and
 * `## Learned` once each in that order, and leaves everything before `## Learned` as it is now. The keeper may
 * rewrite `## Learned` only.
 */
export function checkNotes({ content, current }: CheckNotesInput): void {
  if (Buffer.byteLength(content, 'utf-8') >= MAX_NOTES_BYTES) {
    throw new ToolError({ message: 'notes.md must stay under 16 KiB' });
  }

  if (!isInOrder({ content })) {
    throw new ToolError({ message: 'notes.md has only the sections ## Scope, ## Answers and ## Learned, once each and in that order; put what you learned under ## Learned' });
  }

  if (readBeforeLearned({ text: content }) !== readBeforeLearned({ text: current })) {
    throw new ToolError({ message: 'you may rewrite only ## Learned; keep ## Scope and ## Answers exactly as they are' });
  }
}
