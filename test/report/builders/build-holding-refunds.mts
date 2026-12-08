/** Builds the holding `refunds` contract shared by the `ask` and `fix` screen fixtures. */
import type { ContractReport } from 'tenet/report';
import { buildClause } from './build-clause.mts';
import { buildContract } from './build-contract.mts';
import { REFUND_CLAUSE } from './constants.mts';

/** Returns a `refunds` contract whose single stated refund-cap clause holds by script. */
export function buildHoldingRefunds(): ContractReport {
  const clause = buildClause({
    by: 'script',
    sentence: REFUND_CLAUSE,
    source: { by: '@macromackie', on: '2026-11-30', type: 'stated' },
    state: 'holds',
  });

  return buildContract({ clauses: [clause], kind: 'function', name: 'refunds' });
}
