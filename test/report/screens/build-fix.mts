/** Builds the `fix` screen report fixture. */
import type { Report } from 'tenet/report';
import { buildCounts, buildHoldingRefunds, buildReport, deriveSlug, REFUND_CLAUSE } from '../builders/index.mts';

const PATCH_DIFF = [
  '--- a/packages/billing/src/refunds/refund.ts',
  '+++ b/packages/billing/src/refunds/refund.ts',
  '@@ -41,3 +41,3 @@',
  '-  const cents = Math.ceil(amount);',
  '+  const cents = Math.floor(amount);',
  '',
].join('\n');

/** Builds the `fix` golden report matching `screens::work::build_fix`. */
export function buildFix(): Report {
  const refunds = buildHoldingRefunds();
  const clauseId = deriveSlug({ sentence: REFUND_CLAUSE });

  return {
    ...buildReport({ command: 'fix', contracts: 1 }),
    contracts: [refunds],
    next: [{ command: 'tenet check', why: 'Confirm that every contract still holds.' }],
    patch: {
      accepted_by: ['refunds', 'fixed-suite'],
      diff: PATCH_DIFF,
      files: [
        { outcome: 'applied', path: 'packages/billing/src/refunds/refund.ts' },
        { outcome: 'created', path: 'packages/billing/src/refunds/cap.ts' },
        { outcome: 'left_alone', path: 'packages/billing/src/ledger.ts' },
      ],
      fixes: [{ clause: clauseId, contract: 'refunds' }],
    },
    summary: {
      ...buildCounts({ holds: 1, unverified: 0, violated: 0 }),
      by_script: 1,
      cost_usd: 0.12,
      duration_ms: 21_300,
    },
  };
}
