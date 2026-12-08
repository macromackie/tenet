/** Draws the progress funnel of `tenet improve`: counts per stage and budget spent. */
import { Option } from 'effect';
import type { Funnel, Summary } from '../model/index.mts';
import type { Draw } from './format/index.mts';
import { markTone } from './paint/index.mts';
import { fillToWidth, formatCost } from './words/index.mts';

const FUNNEL_NAME_WIDTH = 16;

/** Input of `drawFunnel`. */
type DrawFunnelInput = {
  readonly draw: Draw;
  readonly funnel: Funnel;
  readonly summary: Summary;
};

function formatSpentLine({ draw, funnel, summary }: DrawFunnelInput): string {
  const spent = formatCost({ usd: summary.cost_usd });
  const budgetOption = Option.fromNullishOr(funnel.budget_usd);
  const withLimit = Option.map(budgetOption, (limit) => `${spent} of ${formatCost({ usd: limit })}`);
  const budget = Option.getOrElse(withLimit, () => spent);
  const spentPadded = fillToWidth({ text: 'spent', width: FUNNEL_NAME_WIDTH });
  const spentLabel = markTone({ paint: draw.paint, text: spentPadded, tone: 'dim' });

  return `  ${spentLabel}${budget}`;
}

/** Renders the six aligned rows of a `tenet improve` funnel and its budget usage. */
export function drawFunnel({ draw, funnel, summary }: DrawFunnelInput): readonly string[] {
  const counts = [
    { name: 'pieces visited', value: funnel.pieces_visited },
    { name: 'clauses passed', value: funnel.clauses_passed },
    { name: 'candidates', value: funnel.candidates },
    { name: 'bugs confirmed', value: funnel.bugs_confirmed },
    { name: 'fixes kept', value: funnel.fixes_kept },
  ] as const;

  const lengths = counts.map((entry) => String(entry.value).length);
  const digits = Math.max(1, ...lengths);

  const countLines = counts.map((entry) => {
    const padded = fillToWidth({ text: entry.name, width: FUNNEL_NAME_WIDTH });
    const label = markTone({ paint: draw.paint, text: padded, tone: 'dim' });

    return `  ${label}${String(entry.value).padStart(digits, ' ')}`;
  });

  return [...countLines, formatSpentLine({ draw, funnel, summary })];
}
