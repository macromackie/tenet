/** Building an unverified `ClauseReport` with its reason. */
import type { Clause, Reason } from '../contracts/index.mts';
import type { ClauseReport } from '../report/index.mts';

/** Input of `buildUnverifiedClause`. */
type BuildUnverifiedClauseInput = Readonly<{ clause: Clause; reason: Reason }>;

/** Builds an unverified `ClauseReport` with `reason`. */
export function buildUnverifiedClause({ clause, reason }: BuildUnverifiedClauseInput): ClauseReport {
  return {
    by: 'none',
    cached: false,
    findings: [],
    id: clause.id,
    reason,
    sentence: clause.sentence,
    source: clause.source,
    state: 'unverified',
  };
}
