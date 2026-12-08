/** Builds the violated refund-cap clause shared by `scan`, `improve`, and `pull-request` fixtures. */
import type { ClauseReport, DecidedBy } from 'tenet/report';
import { buildClause } from './build-clause.mts';
import { buildRefundFinding } from './build-refund-finding.mts';
import { REFUND_CLAUSE } from './constants.mts';

/** Input of `buildViolatedRefund`. */
type BuildViolatedRefundInput = { readonly by: DecidedBy };

/** Returns the violated refund-cap clause with its standard finding, decided by `by`. */
export function buildViolatedRefund({ by }: BuildViolatedRefundInput): ClauseReport {
  const finding = buildRefundFinding();

  return buildClause({
    by,
    findings: [finding],
    sentence: REFUND_CLAUSE,
    source: { by: '@macromackie', on: '2026-11-30', type: 'stated' },
    state: 'violated',
  });
}
