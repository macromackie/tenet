/** Builds the `require` screen report fixture. */
import type { Report } from 'tenet/report';
import { buildClause, buildContract, buildCounts, buildReport } from '../builders/index.mts';

/** Builds the `require` golden report matching `screens::work::require`. */
export function buildRequire(): Report {
  const added = buildClause({
    by: 'script',
    sentence: 'Retries stop after three attempts.',
    source: { by: '@macromackie', on: '2026-11-30', type: 'stated' },
    state: 'holds',
  });

  return {
    ...buildReport({ command: 'require', contracts: 9 }),
    changes: [
      { action: 'updated', path: 'packages/api/.contracts/api-timeouts/CONTRACT.md', what: 'added the clause' },
      {
        action: 'created',
        path: 'packages/api/.contracts/api-timeouts/assets/checks/retries.test.mjs',
        what: 'check for the clause',
      },
      {
        action: 'updated',
        path: 'packages/api/.contracts/api-timeouts/assets/receipt.json',
        what: 'the keeper passed its exam',
      },
    ],
    contracts: [buildContract({ clauses: [added], kind: 'boundary', name: 'api-timeouts' })],
    summary: {
      ...buildCounts({ holds: 1, unverified: 0, violated: 0 }),
      by_script: 1,
      cost_usd: 0.09,
      duration_ms: 18_400,
    },
  };
}
