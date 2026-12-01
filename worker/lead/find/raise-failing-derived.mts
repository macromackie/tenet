import type { Event } from '../../protocol/index.mts';
import { buildQuestion } from './build-question.mts';
import type { FoundCandidate } from './types.mts';

/** Input of `raiseFailingDerived`. `why` says why the second reader found the code intended, and `failure` why no rewrite came. */
type RaiseFailingDerivedInput = { readonly candidate: FoundCandidate; readonly failure: string; readonly why: string };

/** Builds the `failing_derived` question, asked by the lead, for a derived clause it could not rewrite. */
export function raiseFailingDerived({ candidate, failure, why }: RaiseFailingDerivedInput): Event {
  const text = `The derived clause "${candidate.clause.sentence}" fails on code the second reader finds intended. Is the clause or the code wrong?`;

  return buildQuestion({ askedBy: 'lead', candidate, detail: `${why} The lead could not rewrite it: ${failure}`, intendedLabel: 'the clause is wrong: drop it', kind: 'failing_derived', text });
}
