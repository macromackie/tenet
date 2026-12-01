import { Option } from 'effect';
import type { QuestionEffect } from '../../protocol/index.mts';
import type { FoundCandidate } from './types.mts';

/** Input of `readIntendedEffect`. */
type ReadIntendedEffectInput = { readonly candidate: FoundCandidate };

/**
 * What answering "the code is intended" does. The clause is dropped. A shadow candidate is not about the clause's
 * sentence, so the answer is kept as a note for the keeper instead.
 */
export function readIntendedEffect({ candidate }: ReadIntendedEffectInput): QuestionEffect {
  if (candidate.source === 'shadow') {
    const input = Option.getOrElse(candidate.input, () => 'the reported input');

    return { do: 'note', text: `The behavior on ${input} is intended, although clean rewrites disagree with it.` };
  }

  return { do: 'drop' };
}
