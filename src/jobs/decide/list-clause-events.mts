/** Turning the verdicts of one contract into events. */
import { Option } from 'effect';
import type { Clause, Contract, Event } from '../../protocol/index.mts';
import type { Verdict } from './types.mts';

/** Input of `buildClauseEvents`. */
type BuildClauseEventsInput = { readonly contract: string; readonly verdict: Verdict };

/** Builds the events of one clause. `reason` is written only for an unverified clause, and `check` only when one failed. */
function buildClauseEvents({ contract, verdict }: BuildClauseEventsInput): readonly Event[] {
  const { by, clause, costUsd, findings, state } = verdict;
  const base = { by, clause: clause.id, contract, cost_usd: costUsd, event: 'clause', findings, state } as const;
  const reasons = Option.map(verdict.reason, (why) => ({ reason: why }));
  const checks = Option.map(verdict.check, (failed) => ({ check: failed }));
  const reason = Option.getOrElse(reasons, () => ({}));
  const check = Option.getOrElse(checks, () => ({}));
  const asked = Option.toArray(verdict.question);
  const questions = asked.map((question): Event => ({ contract, event: 'question', question }));

  return [...questions, { ...base, ...reason, ...check }];
}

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
