/** Turning the verdicts of one contract into events. */
import type { Clause, Contract, Event } from '../../protocol/index.mts';
import { buildClauseEvents } from './build-clause-events.mts';
import type { Verdict } from './types.mts';

/** Input of `listClauseEvents`. */
type ListClauseEventsInput = { readonly clauses: readonly Clause[]; readonly contract: Contract; readonly verdicts: readonly Verdict[] };

/** Each clause's events, in the order of `clauses`. A clause with no verdict has none. */
export function listClauseEvents({ clauses, contract, verdicts }: ListClauseEventsInput): readonly Event[] {
  const pairs = verdicts.map((verdict) => [verdict.clause.id, verdict] as const);
  const clauseVerdicts = new Map(pairs);

  return clauses.flatMap((clause) => {
    const found = clauseVerdicts.get(clause.id);

    if (found === undefined) {
      return [];
    }

    return buildClauseEvents({ contract: contract.name, verdict: found });
  });
}

