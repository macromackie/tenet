import { Option } from 'effect';
import type { Event, Source } from '../../protocol/index.mts';
import { buildQuestion } from './build-question.mts';
import type { FoundCandidate, Judgment } from './types.mts';

/** Input of `protectStatedClause`. */
type ProtectStatedClauseInput = { readonly candidate: FoundCandidate; readonly judgment: Judgment };

/** The sources whose clauses the lead never changes. */
const PROTECTED_SOURCES: ReadonlySet<Source['type']> = new Set(['pack', 'stated']);

/**
 * The lead never changes a stated clause or a pack clause. For such a clause judged `intended`, this returns the
 * question that asks a person whether the clause or the code is wrong. For any other clause it returns none, and the
 * caller may change the clause.
 */
export function protectStatedClause({ candidate, judgment }: ProtectStatedClauseInput): Option.Option<Event> {
  const { sentence, source } = candidate.clause;

  if (!PROTECTED_SOURCES.has(source.type)) {
    return Option.none();
  }

  const text = `The second reader finds the code intended, but it fails the ${source.type} clause "${sentence}" Is the clause or the code wrong?`;
  const question = buildQuestion({ askedBy: 'examiner', candidate, detail: judgment.reason, intendedLabel: 'the clause is wrong: drop it', kind: 'disagreement', text });

  return Option.some(question);
}
