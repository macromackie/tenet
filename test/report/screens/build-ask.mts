/** Builds the `ask` screen report fixture. */
import { createSummary, type Report } from 'tenet/report';
import { buildHoldingRefunds, buildReport, deriveSlug, REFUND_CLAUSE } from '../builders/index.mts';

/** Builds the `ask` golden report matching `screens::work::build_ask`. */
export function buildAsk(): Report {
  const refunds = buildHoldingRefunds();
  const clauseId = deriveSlug({ sentence: REFUND_CLAUSE });

  return {
    ...buildReport({ command: 'ask', contracts: 1 }),
    answer: {
      clauses: [clauseId],
      contract: 'refunds',
      evidence: [],
      suggestion: 'Round down, or cap the refund at the charge.',
      text: 'A charge of 10.005 would refund 10.01, which breaks "A refund never exceeds its charge."',
      verdict: 'no',
    },
    contracts: [refunds],
    summary: { ...createSummary(), cost_usd: 0.0009, duration_ms: 2_100 },
  };
}
