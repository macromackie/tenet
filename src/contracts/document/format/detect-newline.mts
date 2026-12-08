/** Detecting the line ending convention of a document (`\r\n` or `\n`). */
import type { LineEnding } from '../types.mts';

/** Input of `detectNewline`. */
type DetectNewlineInput = Readonly<{ text: string }>;

/** Detects whether the first line break of `text` is CRLF or LF (defaulting to LF). */
export function detectNewline({ text }: DetectNewlineInput): LineEnding {
  const breakAt = text.indexOf('\n');

  if (breakAt > 0 && text[breakAt - 1] === '\r') {
    return '\r\n';
  }

  return '\n';
}
