/** Draws non-clause notice lines for a terminal report. */
import { cleanLine } from '../../clean/index.mts';
import type { Report } from '../../model/index.mts';
import type { Draw } from '../format/index.mts';
import { markTone } from '../paint/index.mts';

/** Input of `drawNotices`. */
type DrawNoticesInput = { readonly draw: Draw; readonly report: Report };

/** Renders one indented `note` line for each non-empty notice in `report`. */
export function drawNotices({ draw, report }: DrawNoticesInput): readonly string[] {
  const badge = markTone({ paint: draw.paint, text: 'note', tone: 'unverified' });

  return report.notices
    .map((notice) => cleanLine({ text: notice }))
    .filter((notice) => notice.length > 0)
    .map((notice) => `  ${badge}  ${notice}`);
}
