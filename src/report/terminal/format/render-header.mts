/** Renders a card header line: a toned status word, bold contract name, and sanitized sentence. */
import { cleanLine } from '../../clean/index.mts';
import { markTone, type Tone } from '../paint/index.mts';
import type { Draw } from './types.mts';

/** Input of `renderHeader`. */
type RenderHeaderInput = {
  readonly draw: Draw;
  readonly name: string;
  readonly text: string;
  readonly tone: Tone;
  readonly word: string;
};

/** Formats `<word>  <name>: <text>` with `word` in `tone` and `<name>:` in bold. */
export function renderHeader({ draw, name, text, tone, word }: RenderHeaderInput): string {
  const cleanName = cleanLine({ text: name });
  const namePart = markTone({ paint: draw.paint, text: `${cleanName}:`, tone: 'bold' });
  const wordPart = markTone({ paint: draw.paint, text: word, tone });

  return `${wordPart}  ${namePart} ${cleanLine({ text })}`;
}
