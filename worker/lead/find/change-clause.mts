import { Option, Result } from 'effect';
import type { Event } from '../../protocol/index.mts';
import { raiseFailingDerived } from './raise-failing-derived.mts';
import type { Rewrite } from './rewrite-clause.mts';
import type { FoundCandidate } from './types.mts';

/** Input of `changeClause`. The candidate's clause is observed or derived, and `rewrite` is the lead's rewrite of it. */
type ChangeClauseInput = { readonly candidate: FoundCandidate; readonly rewrite: Rewrite; readonly why: string };

/**
 * Builds the event for an intended observed or derived clause. A rewrite replaces it and keeps its source, so an
 * observed clause stays observed and a derived one keeps its `from`. A drop removes it. When the rewrite failed, an
 * observed clause is dropped and a derived one raises a `failing_derived` question.
 */
export function changeClause({ candidate, rewrite, why }: ChangeClauseInput): Event {
  const { id, source } = candidate.clause;
  const { name } = candidate.contract;

  if (Result.isFailure(rewrite.sentence)) {
    if (source.type === 'derived') {
      return raiseFailingDerived({ candidate, failure: rewrite.sentence.failure, why });
    }

    return { change: { drop_clause: { id } }, event: 'contract', name };
  }

  if (Option.isNone(rewrite.sentence.success)) {
    return { change: { drop_clause: { id } }, event: 'contract', name };
  }

  return { change: { replace_clause: { id, sentence: rewrite.sentence.success.value, source } }, event: 'contract', name };
}
