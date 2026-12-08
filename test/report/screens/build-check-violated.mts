/** Builds the `check-violated` screen report fixture. */
import type { ContractReport, Report } from 'tenet/report';
import { buildClause, buildContract, buildCounts, buildFinding, buildReport, TIMEOUT_CLAUSE } from '../builders/index.mts';

function buildTimeoutsContract(): ContractReport {
  const finding = buildFinding({
    column: 14,
    endColumn: 40,
    expected: '0',
    fix: { edits: [], summary: 'use ?? in place of ||' },
    foundBy: 'script checks/zero-disables.test.ts',
    label: '0 falls through to the default',
    line: 41,
    observed: 'resolveTimeout({ timeout: 0 }) returned 30000',
    path: 'packages/api/src/timeouts.ts',
  });

  const violated = buildClause({
    by: 'script',
    findings: [finding],
    sentence: TIMEOUT_CLAUSE,
    source: { by: '@macromackie', on: '2026-11-30', type: 'stated' },
    state: 'violated',
  });

  const retries = buildClause({
    by: 'none',
    reason: 'no_model',
    sentence: 'Retries stop after three attempts.',
    source: { from: 'the retry loop in `request()`', type: 'derived' },
    state: 'unverified',
  });

  const deadline = buildClause({
    by: 'none',
    reason: 'budget',
    sentence: 'A request without a deadline gets the default deadline.',
    source: { type: 'pack' },
    state: 'unverified',
  });

  return buildContract({ clauses: [violated, retries, deadline], kind: 'boundary', name: 'api-timeouts' });
}

/** Builds the `check-violated` golden report matching `screens::check::check_violated`. */
export function buildCheckViolated(): Report {
  return {
    ...buildReport({ command: 'check', contracts: 9 }),
    contracts: [buildTimeoutsContract()],
    next: [{ command: 'tenet fix api-timeouts', why: '1 clause is violated.' }],
    summary: {
      ...buildCounts({ holds: 38, unverified: 2, violated: 1 }),
      by_reading: 4,
      by_script: 34,
      cost_usd: 0.004,
      duration_ms: 1_200,
    },
  };
}
