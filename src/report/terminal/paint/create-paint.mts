/** Creates a `Paint` configuration with Unicode box-drawing or ASCII fallback glyphs. */
import type { Paint } from './types.mts';

/** Input of `createPaint`. */
type CreatePaintInput = { readonly useColor: boolean; readonly useUnicode: boolean };

/** Builds a `Paint` value with either Unicode box-drawing glyphs or ASCII substitutes. */
export function createPaint({ useColor, useUnicode }: CreatePaintInput): Paint {
  if (useUnicode) {
    return {
      emptyCell: '\u{2591}',
      frameBottom: '\u{2570}\u{2500}',
      frameSide: '\u{2502}',
      frameSkip: '\u{2506}',
      frameTop: '\u{256D}\u{2500}[',
      fullCell: '\u{2588}',
      underline: '\u{2500}',
      useColor,
      useUnicode,
    };
  }

  return {
    emptyCell: '.',
    frameBottom: '|-',
    frameSide: '|',
    frameSkip: ':',
    frameTop: '|-[',
    fullCell: '#',
    underline: '^',
    useColor,
    useUnicode,
  };
}
