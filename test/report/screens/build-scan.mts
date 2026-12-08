/** Builds the `scan` screen report fixture. */
import type { ContractReport, Piece, Report } from 'tenet/report';
import { buildClause, buildContract, buildCounts, buildPiece, buildReport, buildViolatedRefund } from '../builders/index.mts';

function buildScanPieces(): readonly Piece[] {
  const exportPiece = buildPiece({
    holds: 0,
    kind: 'mixed',
    path: 'packages/billing/src/export.ts',
    reason: 'Formats rows and writes files in one function.',
    split: [
      { kind: 'function', path: 'packages/billing/src/export/format.ts' },
      { kind: 'boundary', path: 'packages/billing/src/export/write.ts' },
    ],
    unverified: 2,
    violated: 0,
  });

  const legacyPiece = buildPiece({
    holds: 0,
    kind: 'exempt',
    path: 'packages/legacy/',
    reason: 'Generated client.',
    unverified: 0,
    violated: 0,
  });

  return [
    buildPiece({ holds: 1, kind: 'function', path: 'packages/billing/src/refunds/', unverified: 1, violated: 1 }),
    exportPiece,
    legacyPiece,
  ];
}

function buildScanRefunds(): ContractReport {
  const violated = buildViolatedRefund({ by: 'script' });

  const idempotent = buildClause({
    by: 'script',
    sentence: 'Refunding twice with the same request id changes nothing.',
    source: { from: 'the doc comment on `refund()`', type: 'derived' },
    state: 'holds',
  });

  const emptyBatch = buildClause({
    by: 'none',
    reason: 'exam_failed',
    sentence: 'An empty batch returns an empty result.',
    source: { type: 'observed' },
    state: 'unverified',
  });

  return buildContract({ clauses: [violated, idempotent, emptyBatch], kind: 'function', name: 'refunds' });
}

/** Builds the `scan` golden report matching `screens::home::scan`. */
export function buildScan(): Report {
  return {
    ...buildReport({ command: 'scan', contracts: 1 }),
    changes: [
      { action: 'created', path: 'packages/billing/.contracts/refunds/CONTRACT.md', what: 'drafted 3 clauses' },
      {
        action: 'created',
        path: 'packages/billing/.contracts/refunds/assets/checks/refund-cap.test.mjs',
        what: 'check for a refund never exceeding its charge',
      },
      { action: 'created', path: 'tenet.toml', what: 'detected the pack typescript' },
    ],
    contracts: [buildScanRefunds()],
    next: [{ command: 'tenet fix refunds', why: "1 clause is violated on today's code." }],
    pieces: buildScanPieces(),
    summary: {
      ...buildCounts({ holds: 1, unverified: 1, violated: 1 }),
      by_script: 2,
      catch_rate: 0.78,
      cost_usd: 0.41,
      duration_ms: 48_200,
      script_share: 0.67,
    },
  };
}
