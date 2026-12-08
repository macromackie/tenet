/** Computes the prose wrapping width after its two-space indent. */
import type { Draw } from './types.mts';

const TEXT_INDENT_COLUMNS = 2;
const MIN_TEXT_COLUMNS = 40;
const MAX_TEXT_COLUMNS = 80;

/** Input of `measureTextWidth`. */
type MeasureTextWidthInput = { readonly draw: Draw };

/** Returns the column width to which indented prose is wrapped, clamped between 40 and 80 minus the 2-column indent. */
export function measureTextWidth({ draw }: MeasureTextWidthInput): number {
  const boundedLow = Math.max(MIN_TEXT_COLUMNS, draw.width);
  const clamped = Math.min(MAX_TEXT_COLUMNS, boundedLow);

  return Math.max(0, clamped - TEXT_INDENT_COLUMNS);
}
