/** The first case an exam failed, as feedback for the keeper. */

import { Option } from 'effect';
import type { Case, GateFeedback } from '../protocol/index.mts';
import { isExpectedAnswer } from './is-expected-answer.mts';
import type { Attempt } from './types.mts';

/** Input of `readFirstFailure`. `cases` are the counted cases, to name the failed case's kind. */
type ReadFirstFailureInput = { readonly attempt: Attempt; readonly cases: readonly Case[]; readonly clause: string };

/** Names the first failed case, its kind and every answer given on it, or none when every case passed. */
export function readFirstFailure({ attempt, cases, clause }: ReadFirstFailureInput): Option.Option<GateFeedback> {
  const found = attempt.results.find((result) => !isExpectedAnswer({ result }));
  const failed = Option.fromNullishOr(found);

  return Option.flatMap(failed, (result) => {
    const exam = cases.find((one) => one.name === result.case);
    const named = Option.fromNullishOr(exam);

    return Option.map(named, (one): GateFeedback => ({ case: result.case, clause, got: result.got, kind: one.kind }));
  });
}
