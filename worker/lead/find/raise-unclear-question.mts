import { Option } from 'effect';
import type { Event } from '../../protocol/index.mts';
import { buildQuestion } from './build-question.mts';
import type { FoundCandidate, Judgment } from './types.mts';

/** Input of `raiseUnclearQuestion`. */
type RaiseUnclearQuestionInput = { readonly candidate: FoundCandidate; readonly judgment: Judgment };

/** Input of `readQuestionText`: the fields it reads of `RaiseUnclearQuestionInput`. */
type ReadQuestionTextInput = Pick<RaiseUnclearQuestionInput, 'candidate'>;

/** The question text: about the clause, or, for a shadow candidate, about the input the rewrites disagree on. */
function readQuestionText({ candidate }: ReadQuestionTextInput): string {
  if (candidate.source === 'shadow') {
    const input = Option.getOrElse(candidate.input, () => 'one input');

    return `Clean rewrites of a piece disagree with the code on ${input}. Is the code wrong?`;
  }

  return `The code fails the clause "${candidate.clause.sentence}" Is that a bug in the code?`;
}

/** Builds the `unclear_bug` question, asked by the examiner, for a candidate the second reader could not decide. */
export function raiseUnclearQuestion({ candidate, judgment }: RaiseUnclearQuestionInput): Event {
  const text = readQuestionText({ candidate });

  return buildQuestion({ askedBy: 'examiner', candidate, detail: judgment.reason, intendedLabel: 'intended: the code is right', kind: 'unclear_bug', text });
}
