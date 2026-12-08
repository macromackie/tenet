/** Builds the shared `refunds` violation finding used across scan, improve, and pull-request screens. */
import type { FindingReport } from 'tenet/report';
import { buildFinding } from './build-finding.mts';

/** Builds the standard refund-cap violation finding with observed, expected, and verified fix. */
export function buildRefundFinding(): FindingReport {
  return buildFinding({
    column: 17,
    endColumn: 34,
    expected: 'at most 1000',
    fix: { edits: [], summary: 'round down' },
    foundBy: 'script checks/refund-cap.test.mjs',
    label: 'rounds up, so a refund can exceed its charge',
    line: 41,
    observed: 'refund(1000.5) returned 1001',
    path: 'packages/billing/src/refunds/refund.ts',
  });
}
