/** Renders a single card row: an indented, dimmed 8-column label and its value. */
import { markTone } from '../paint/index.mts';
import { fillToWidth } from '../words/index.mts';
import type { Draw } from './types.mts';

/** The width of a card row label, such as `observed` or `found by`. */
const ROW_NAME_WIDTH = 8;

/** Input of `renderRow`. */
type RenderRowInput = {
  readonly draw: Draw;
  readonly name: string;
  readonly value: string;
};

/** Formats one card row with a two-space indent, dimmed padded label, two spaces, and value. */
export function renderRow({ draw, name, value }: RenderRowInput): string {
  const padded = fillToWidth({ text: name, width: ROW_NAME_WIDTH });
  const label = markTone({ paint: draw.paint, text: padded, tone: 'dim' });

  return `  ${label}  ${value}`;
}
