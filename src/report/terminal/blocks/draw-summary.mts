/** Draws the one-line run summary: clause counts, script share, cached count, cost, and duration. */
import { Option } from 'effect';
import type { Report, Summary } from '../../model/index.mts';
import type { Draw } from '../format/index.mts';
import { markTone, type Paint } from '../paint/index.mts';
import { countItems, formatCost, formatDuration } from '../words/index.mts';

const TWICE_HUNDRED_PERCENT = 200;
const TWICE = 2;

type ComputeWholePercentInput = { readonly part: number; readonly total: number };
type FormatCountBadgesInput = { readonly paint: Paint; readonly summary: Summary };
type FormatClausePartsInput = { readonly paint: Paint; readonly summary: Summary; readonly total: number };

/** Input of `drawSummary`. */
type DrawSummaryInput = { readonly draw: Draw; readonly report: Report };

function computeWholePercent({ part, total }: ComputeWholePercentInput): Option.Option<number> {
  if (total === 0) {
    return Option.none();
  }

  const rounded = Math.floor((part * TWICE_HUNDRED_PERCENT + total) / (total * TWICE));

  return Option.some(rounded);
}

type FormatOptionalBadgeInput = { readonly count: number; readonly label: string; readonly paint: Paint; readonly tone: 'unverified' | 'violated' };

function formatOptionalBadge({ count, label, paint, tone }: FormatOptionalBadgeInput): readonly string[] {
  if (count === 0) {
    return [];
  }

  const text = `${String(count)} ${label}`;

  return [markTone({ paint, text, tone })];
}

function formatCountBadges({ paint, summary }: FormatCountBadgesInput): readonly string[] {
  const holdsText = countItems({ many: 'hold', number: summary.holds, one: 'holds' });

  return [
    markTone({ paint, text: holdsText, tone: 'holds' }),
    ...formatOptionalBadge({ count: summary.violated, label: 'violated', paint, tone: 'violated' }),
    ...formatOptionalBadge({ count: summary.unverified, label: 'unverified', paint, tone: 'unverified' }),
  ];
}

function formatClauseParts({ paint, summary, total }: FormatClausePartsInput): readonly string[] {
  if (total === 0) {
    return ['no clauses considered'];
  }

  const counts = formatCountBadges({ paint, summary });
  const totalLabel = countItems({ many: 'clauses', number: total, one: 'clause' });
  const share = computeWholePercent({ part: summary.by_script, total });
  const formattedShare = Option.map(share, (percent) => `${String(percent)}% by script`);
  const shareParts = Option.toArray(formattedShare);

  return [`${totalLabel}: ${counts.join(', ')}`, ...shareParts];
}

/** Renders the summary line with clause counts, script share, cached count, cost, and duration. */
export function drawSummary({ draw, report }: DrawSummaryInput): string {
  const { summary } = report;
  const total = summary.holds + summary.violated + summary.unverified;
  const parts = [...formatClauseParts({ paint: draw.paint, summary, total })];

  if (summary.cached > 0) {
    const cachedLabel = `${String(summary.cached)} cached`;

    parts.push(cachedLabel);
  }

  const cost = formatCost({ usd: summary.cost_usd });
  const duration = formatDuration({ ms: summary.duration_ms });

  return [...parts, cost, duration].join('   ');
}
