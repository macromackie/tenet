/** Builds the `check-unverified` screen report fixture. */
import type { ContractReport, Report } from 'tenet/report';
import { buildClause, buildContract, buildCounts, buildFinding, buildQuestion, buildReport } from '../builders/index.mts';

function buildExportContract(): ContractReport {
  const atFaultFinding = buildFinding({
    foundBy: 'reading',
    label: "The check's stand-in user lacks the email that the export now reads.",
    line: 14,
    path: 'packages/api-export/.contracts/api-export/CONTRACT.md',
  });

  const clauses = [
    buildClause({
      by: 'script',
      sentence: 'An export lists rows in id order.',
      source: { by: '@macromackie', on: '2026-11-02', type: 'stated' },
      state: 'holds',
    }),
    buildClause({
      by: 'none',
      reason: 'receipt_stale',
      sentence: 'An empty input returns an empty export.',
      source: { type: 'observed' },
      state: 'unverified',
    }),
    buildClause({
      by: 'second_reader',
      reason: 'disagreement',
      sentence: 'Exports never include a deleted row.',
      source: { from: 'the export tests', type: 'derived' },
      state: 'unverified',
    }),
    buildClause({
      by: 'reading',
      findings: [atFaultFinding],
      reason: 'check_error',
      sentence: 'An export names the user who asked for it.',
      source: { by: '@macromackie', on: '2026-11-02', type: 'stated' },
      state: 'unverified',
    }),
  ];

  return buildContract({ clauses, kind: 'boundary', name: 'api-export' });
}

/** Builds the `check-unverified` golden report matching `screens::check::check_unverified`. */
export function buildCheckUnverified(): Report {
  const asked = buildQuestion({
    contract: 'api-export',
    detail: 'Which one is right?',
    id: 'q-5be0a1c4',
    kind: 'disagreement',
    path: 'packages/api/src/export.ts',
    text: 'The keeper saw a deleted row in an export, and the second reader did not.',
  });

  return {
    ...buildReport({ command: 'check', contracts: 1 }),
    contracts: [buildExportContract()],
    next: [
      {
        command: 'tenet scan',
        why: '1 clause changed after its exam. 1 clause has a check that cannot be trusted on the code as it is.',
      },
      { command: 'tenet review', why: '1 question needs you.' },
    ],
    questions: [asked],
    summary: {
      ...buildCounts({ holds: 1, unverified: 3, violated: 0 }),
      by_reading: 2,
      by_script: 1,
      cost_usd: 0.0021,
      duration_ms: 3_400,
      questions: 1,
    },
  };
}
