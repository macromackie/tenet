/** Language-aware comment stripper that preserves string literals and block-comment line structure. */
import { Option } from 'effect';

type StripCommentsInput = {
  readonly isGo: boolean;
  readonly isHashLanguage: boolean;
  readonly isRust: boolean;
  readonly text: string;
};

type PositionInput = { readonly pos: number; readonly text: string };
type ScanInput = StripCommentsInput & { readonly pos: number };
type ScanQuotedInput = PositionInput & { readonly allowEscape: boolean; readonly delimiter: string };
type ScanStep = { readonly emitted: string; readonly next: number };

const WORD_CHAR = /[A-Za-z0-9_]/v;
const HORIZONTAL_SPACE = /[ \t]/v;
const ESCAPE_STEP = 2;
const CHAR_CLOSE_OFFSET = 2;
const BLOCK_MARKER_LENGTH = 2;

function scanQuoted({ allowEscape, delimiter, pos, text }: ScanQuotedInput): number {
  let index = pos + delimiter.length;

  while (index < text.length) {
    if (allowEscape && text[index] === '\\') {
      index += ESCAPE_STEP;
    } else if (text.startsWith(delimiter, index)) {
      return index + delimiter.length;
    } else {
      index += 1;
    }
  }

  return text.length;
}

function isRustCharLiteral({ pos, text }: PositionInput): boolean {
  const next = text[pos + 1];

  if (next === undefined || next === '\n') {
    return false;
  }

  if (next === '\\') {
    return true;
  }

  return text[pos + CHAR_CLOSE_OFFSET] === "'";
}

function readDoubleQuoteDelimiter({ isHashLanguage, pos, text }: ScanInput): Option.Option<string> {
  if (isHashLanguage && text.startsWith('"""', pos)) {
    return Option.some('"""');
  }

  return Option.some('"');
}

function readSingleQuoteDelimiter({ isHashLanguage, isRust, pos, text }: ScanInput): Option.Option<string> {
  if (isRust && !isRustCharLiteral({ pos, text })) {
    return Option.none();
  }

  if (isHashLanguage && text.startsWith("'''", pos)) {
    return Option.some("'''");
  }

  return Option.some("'");
}

function readStringDelimiter(input: ScanInput): Option.Option<string> {
  const ch = input.text[input.pos];

  if (ch === '"') {
    return readDoubleQuoteDelimiter(input);
  }

  if (ch === "'") {
    return readSingleQuoteDelimiter(input);
  }

  if (ch === '`' && !input.isHashLanguage) {
    return Option.some('`');
  }

  return Option.none();
}

function scanLineCommentEnd({ pos, text }: PositionInput): number {
  const newline = text.indexOf('\n', pos);

  if (newline === -1) {
    return text.length;
  }

  return newline;
}

function skipHorizontalSpace({ pos, text }: PositionInput): number {
  let index = pos;

  while (index < text.length && HORIZONTAL_SPACE.test(text[index] ?? '')) {
    index += 1;
  }

  return index;
}

function readBlockEnd({ pos, text }: PositionInput): number {
  const close = text.indexOf('*/', pos + BLOCK_MARKER_LENGTH);

  if (close === -1) {
    return text.length;
  }

  return close + BLOCK_MARKER_LENGTH;
}

function scanBlockComment({ pos, text }: PositionInput): ScanStep {
  const end = readBlockEnd({ pos, text });
  const newlines = (text.slice(pos, end).match(/\n/gv) ?? []).length;

  if (newlines > 0) {
    return { emitted: '\n'.repeat(newlines), next: end };
  }

  if (pos === 0 || text[pos - 1] === '\n') {
    return { emitted: '', next: skipHorizontalSpace({ pos: end, text }) };
  }

  if (WORD_CHAR.test(text[pos - 1] ?? '')) {
    return { emitted: ' ', next: end };
  }

  return { emitted: '', next: end };
}

function isLineCommentStart({ isHashLanguage, pos, text }: ScanInput): boolean {
  if (isHashLanguage) {
    return text[pos] === '#';
  }

  return text.startsWith('//', pos);
}

type ScanQuotedStepInput = ScanInput & Readonly<{ delimiter: string }>;

function scanQuotedStep({ delimiter, isGo, pos, text }: ScanQuotedStepInput): ScanStep {
  const allowEscape = !(isGo && delimiter === '`');
  const next = scanQuoted({ allowEscape, delimiter, pos, text });

  return { emitted: text.slice(pos, next), next };
}

function scanStep(input: ScanInput): ScanStep {
  const { isHashLanguage, pos, text } = input;
  const delimiter = readStringDelimiter(input);

  if (Option.isSome(delimiter)) {
    return scanQuotedStep({ ...input, delimiter: delimiter.value });
  }

  if (isLineCommentStart(input)) {
    return { emitted: '', next: scanLineCommentEnd({ pos, text }) };
  }

  if (!isHashLanguage && text.startsWith('/*', pos)) {
    return scanBlockComment({ pos, text });
  }

  return { emitted: text[pos] ?? '', next: pos + 1 };
}

/** Strips comments from source text without corrupting strings, Rust attributes/lifetimes, or top-level indentation. */
export function stripComments(input: StripCommentsInput): string {
  const chunks: string[] = [];
  let pos = 0;

  while (pos < input.text.length) {
    const step = scanStep({ ...input, pos });

    chunks.push(step.emitted);

    pos = step.next;
  }

  return chunks.join('');
}
