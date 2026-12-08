/** Wraps terminal text in ANSI SGR color sequences for a semantic `Tone`. */
import type { Paint, Tone } from './types.mts';

const TONE_CODES = {
  bold: '1',
  dim: '2',
  gutter: '1;34',
  holds: '32',
  unverified: '1;33',
  violated: '1;31',
} as const satisfies Readonly<Record<Tone, string>>;

/** Input of `markTone`. */
type MarkToneInput = { readonly paint: Paint; readonly text: string; readonly tone: Tone };

/** Paints `text` in the color of `tone`, or returns `text` unchanged when color is off or `text` is empty. */
export function markTone({ paint, text, tone }: MarkToneInput): string {
  if (!paint.useColor || text.length === 0) {
    return text;
  }

  return `\u{1B}[${TONE_CODES[tone]}m${text}\u{1B}[0m`;
}
