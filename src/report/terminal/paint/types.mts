/** Semantic color tones and resolved glyph sets for terminal painting. */

/** What a piece of text means, which selects its ANSI color when color is enabled. */
export type Tone = 'bold' | 'dim' | 'gutter' | 'holds' | 'unverified' | 'violated';

/** Color preference and resolved Unicode or ASCII frame and bar glyphs. */
export type Paint = {
  readonly emptyCell: string;
  readonly frameBottom: string;
  readonly frameSide: string;
  readonly frameSkip: string;
  readonly frameTop: string;
  readonly fullCell: string;
  readonly underline: string;
  readonly useColor: boolean;
  readonly useUnicode: boolean;
};
