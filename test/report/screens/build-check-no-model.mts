/** Builds the `check-no-model` screen report fixture. */
import type { Report } from 'tenet/report';
import { buildClause, buildContract, buildCounts, buildFinding, buildReport, REFUND_CLAUSE } from '../builders/index.mts';

const CHECK_OUTPUT =
  'TAP version 13\n# refund never exceeds charge\nnot ok 1 - refund never exceeds charge\n  ---\n  expected: 1000\n  actual: 1001\n  ...\n';

/** Builds the `check-no-model` golden report matching `screens::check::check_no_model`. */
export function buildCheckNoModel(): Report {
  const failing = buildFinding({
    foundBy: 'script checks/refund-cap.test.mjs',
    label: 'the check failed',
    line: 1,
    output: CHECK_OUTPUT,
    path: '.contracts/refunds/assets/checks/refund-cap.test.mjs',
  });

  const violated = buildClause({
    by: 'script',
    findings: [failing],
    sentence: REFUND_CLAUSE,
    source: { by: '@macromackie', on: '2026-11-30', type: 'stated' },
    state: 'violated',
  });

  const unverified = buildClause({
    by: 'none',
    reason: 'no_model',
    sentence: 'A refund names its charge in the ledger.',
    source: { from: 'the ledger schema', type: 'derived' },
    state: 'unverified',
  });

  const refunds = buildContract({ clauses: [violated, unverified], kind: 'function', name: 'refunds' });

  return {
    ...buildReport({ command: 'check', contracts: 2 }),
    contracts: [refunds],
    next: [{ command: 'tenet check', why: 'Set OPENROUTER_API_KEY to read the clause that needs it.' }],
    summary: {
      ...buildCounts({ holds: 4, unverified: 1, violated: 1 }),
      by_script: 5,
      duration_ms: 910,
    },
  };
}
