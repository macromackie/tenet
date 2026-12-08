/** Splits text into lines matching Rust's `str::lines()` semantics. */

const LINE_BREAK_PATTERN = /\r?\n/v;
const CRLF_LENGTH = 2;

/** Input of `splitLines`. */
type SplitLinesInput = { readonly text: string };

/** Splits `text` on LF or CRLF, omitting a single trailing line break and returning an empty list for empty text. */
export function splitLines({ text }: SplitLinesInput): readonly string[] {
  if (text.length === 0) {
    return [];
  }

  if (text.endsWith('\r\n')) {
    return text.slice(0, -CRLF_LENGTH).split(LINE_BREAK_PATTERN);
  }

  if (text.endsWith('\n')) {
    return text.slice(0, -1).split(LINE_BREAK_PATTERN);
  }

  return text.split(LINE_BREAK_PATTERN);
}
