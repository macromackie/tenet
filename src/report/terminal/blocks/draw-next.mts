/** Draws the suggested next-command lines at the bottom of a terminal report. */
import { cleanLine } from '../../clean/index.mts';
import type { Report } from '../../model/index.mts';
import type { Draw } from '../format/index.mts';
import { markTone } from '../paint/index.mts';

/** Input of `drawNext`. */
type DrawNextInput = { readonly draw: Draw; readonly report: Report };

/** Renders one indented line per next command, placing `why` before `Next: <command>` when non-empty. */
export function drawNext({ draw, report }: DrawNextInput): readonly string[] {
  return report.next.map((next) => {
    const cleanCommand = cleanLine({ text: next.command });
    const command = markTone({ paint: draw.paint, text: cleanCommand, tone: 'bold' });
    const why = cleanLine({ text: next.why });

    if (why.length === 0) {
      return `  Next: ${command}`;
    }

    return `  ${why}   Next: ${command}`;
  });
}
