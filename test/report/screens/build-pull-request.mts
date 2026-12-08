/** Builds the `pull-request` screen report fixture. */
import type { ContractReport, DecidedBy, Report } from 'tenet/report';
import { buildClause, buildContract, buildCounts, buildQuestion, buildReport, buildViolatedRefund } from '../builders/index.mts';

type BuildHoldingContractInput = { readonly by: DecidedBy; readonly name: string; readonly sentence: string };

function buildHoldingContract({ by, name, sentence }: BuildHoldingContractInput): ContractReport {
  const clause = buildClause({ by, sentence, source: { from: 'the tests', type: 'derived' }, state: 'holds' });

  return buildContract({ clauses: [clause], kind: 'function', name });
}

function buildPullRequestContracts(): readonly ContractReport[] {
  const violated = buildViolatedRefund({ by: 'script' });
  const refunds = buildContract({ clauses: [violated], kind: 'function', name: 'refunds' });

  const unverified = buildClause({
    by: 'none',
    reason: 'behavior_changed',
    sentence: 'An empty input returns an empty export.',
    source: { type: 'observed' },
    state: 'unverified',
  });

  const apiExport = buildContract({ clauses: [unverified], kind: 'boundary', name: 'api-export' });

  return [
    buildHoldingContract({ by: 'script', name: 'billing', sentence: 'An invoice total is the sum of its lines.' }),
    buildHoldingContract({ by: 'script', name: 'ledger', sentence: 'A ledger entry is never edited.' }),
    buildHoldingContract({ by: 'script', name: 'api-timeouts', sentence: '0 means no timeout.' }),
    buildHoldingContract({ by: 'script', name: 'importer', sentence: 'A row with a bad date is rejected.' }),
    buildHoldingContract({ by: 'reading', name: 'sessions', sentence: 'A session expires after 30 days.' }),
    refunds,
    apiExport,
  ];
}

/** Builds the `pull-request` golden report matching `screens::pull_request::pull_request`. */
export function buildPullRequest(): Report {
  const question = buildQuestion({
    contract: 'api-export',
    id: 'q-3fa9c1d2',
    path: 'packages/api/src/export.ts',
    text: 'export() now throws on empty input. Intended?',
  });

  return {
    ...buildReport({ command: 'check', contracts: 7 }),
    changes: [
      {
        action: 'updated',
        clause: { after: '0 means no timeout', before: '0 means use the default' },
        path: 'packages/api/.contracts/api-timeouts/CONTRACT.md',
        what: 'changed a derived clause',
      },
      {
        action: 'created',
        path: 'packages/api/.contracts/export-format/CONTRACT.md',
        what: 'drafted for packages/api/src/export.ts',
      },
    ],
    contracts: buildPullRequestContracts(),
    questions: [question],
    summary: {
      ...buildCounts({ holds: 5, unverified: 1, violated: 1 }),
      by_reading: 1,
      by_script: 5,
      cost_usd: 0.003,
      duration_ms: 5_200,
      questions: 1,
    },
  };
}
