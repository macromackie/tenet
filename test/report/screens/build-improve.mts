/** Builds the `improve` screen report fixture. */
import type { Report } from 'tenet/report';
import { buildContract, buildCounts, buildReport, buildViolatedRefund } from '../builders/index.mts';

/** Builds the `improve` golden report matching `screens::work::build_improve`. */
export function buildImprove(): Report {
  const violated = buildViolatedRefund({ by: 'reading' });
  const refunds = buildContract({ clauses: [violated], kind: 'function', name: 'refunds' });

  return {
    ...buildReport({ command: 'improve', contracts: 6 }),
    changes: [
      { action: 'created', path: 'packages/importer/.contracts/importer/CONTRACT.md', what: 'drafted 5 clauses' },
      { action: 'updated', path: 'packages/billing/src/refunds/refund.ts', what: 'fix kept: round down' },
    ],
    contracts: [refunds],
    funnel: {
      budget_usd: 2,
      bugs_confirmed: 2,
      candidates: 4,
      clauses_passed: 14,
      fixes_kept: 1,
      pieces_visited: 3,
    },
    next: [{ command: 'tenet fix refunds', why: '1 bug is confirmed and not fixed yet.' }],
    summary: {
      ...buildCounts({ holds: 16, unverified: 0, violated: 1 }),
      by_reading: 6,
      by_script: 11,
      cost_usd: 1.84,
      duration_ms: 412_000,
    },
  };
}
