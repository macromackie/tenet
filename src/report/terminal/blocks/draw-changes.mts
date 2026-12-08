/** Draws the lines listing files Tenet wrote: action, aligned path, and summary. */
import { cleanLine } from '../../clean/index.mts';
import type { Action, Change, Report } from '../../model/index.mts';
import { cleanAlignedPaths, type Draw } from '../format/index.mts';
import { markTone, type Tone } from '../paint/index.mts';
import { fillToWidth } from '../words/index.mts';

type ActionStyle = { readonly tone: Tone; readonly word: string };
type DrawChangeLineInput = { readonly change: Change; readonly draw: Draw; readonly path: string; readonly width: number };

const ACTION_STYLES = {
  created: { tone: 'holds', word: 'created' },
  removed: { tone: 'violated', word: 'removed' },
  updated: { tone: 'bold', word: 'updated' },
} as const satisfies Readonly<Record<Action, ActionStyle>>;

const TRAILING_WHITESPACE_PATTERN = /\p{White_Space}+$/v;

/** Input of `drawChanges`. */
type DrawChangesInput = { readonly draw: Draw; readonly report: Report };

function drawChangeLine({ change, draw, path, width }: DrawChangeLineInput): string {
  const style = ACTION_STYLES[change.action];
  const what = cleanLine({ text: change.what });
  const badge = markTone({ paint: draw.paint, text: style.word, tone: style.tone });
  const padded = fillToWidth({ text: path, width });

  return `  ${badge}  ${padded}   ${what}`.replace(TRAILING_WHITESPACE_PATTERN, '');
}

/** Renders one aligned line per file Tenet created, updated, or removed. */
export function drawChanges({ draw, report }: DrawChangesInput): readonly string[] {
  const rawPaths = report.changes.map((change) => change.path);
  const aligned = cleanAlignedPaths({ paths: rawPaths });
  const lines: string[] = [];

  for (const [index, change] of report.changes.entries()) {
    const line = drawChangeLine({ change, draw, path: aligned.paths[index] ?? '', width: aligned.width });

    lines.push(line);
  }

  return lines;
}
