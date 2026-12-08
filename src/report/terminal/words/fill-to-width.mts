/** Right-pads text with spaces to a target Unicode character width. */
import { countChars } from '../../clean/index.mts';

/** Input of `fillToWidth`. */
type FillToWidthInput = { readonly text: string; readonly width: number };

/** Pads `text` on the right with spaces to at least `width` Unicode scalar values. */
export function fillToWidth({ text, width }: FillToWidthInput): string {
  const length = countChars({ text });

  if (length >= width) {
    return text;
  }

  return `${text}${' '.repeat(width - length)}`;
}
