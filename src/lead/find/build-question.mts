import { Option } from 'effect';
import { deriveQuestionId, type Event, type Finding, type Question, type QuestionEffect } from '../../protocol/index.mts';
import type { FoundCandidate } from './types.mts';

/**
 * Input of `buildQuestion`. The first option says the code is wrong and has the `fix` effect. The second says the
 * code is intended, with `intendedLabel`: it drops the clause, or keeps a note for a shadow candidate.
 */
type BuildQuestionInput = {
  readonly askedBy: Question['asked_by'];
  readonly candidate: FoundCandidate;
  readonly detail: string;
  readonly intendedLabel: string;
  readonly kind: Question['kind'];
  readonly text: string;
};

type Place = Pick<Question, 'line' | 'path'>;
type ReadIntendedEffectInput = { readonly candidate: FoundCandidate };

/**
 * What answering "the code is intended" does. The clause is dropped. A shadow candidate is not about the clause's
 * sentence, so the answer is kept as a note for the keeper instead.
 */
function readIntendedEffect({ candidate }: ReadIntendedEffectInput): QuestionEffect {
  if (candidate.source === 'shadow') {
    const input = Option.getOrElse(candidate.input, () => 'the reported input');

    return { do: 'note', text: `The behavior on ${input} is intended, although clean rewrites disagree with it.` };
  }

  return { do: 'drop' };
}

/** The place of a question: the first finding, when there is one. */
function readPlace(findings: readonly Finding[]): Place {
  const [first] = findings;

  if (first === undefined) {
    return {};
  }

  return { line: first.line, path: first.path };
}

/** Builds a `question` event about the candidate's clause, placed at the first finding when there is one. */
export function buildQuestion({ askedBy, candidate, detail, intendedLabel, kind, text }: BuildQuestionInput): Event {
  const clause = candidate.clause.id;
  const id = deriveQuestionId({ clause, kind, text });
  const intendedEffect: QuestionEffect = readIntendedEffect({ candidate });
  const fixOption = { effect: { do: 'fix' }, key: 'b', label: 'a bug: fix the code' } as const;
  const options = [fixOption, { effect: intendedEffect, key: 'i', label: intendedLabel }];
  const place = readPlace(candidate.findings);
  const question: Question = { asked_by: askedBy, clause, detail, id, kind, options, ...place, text };

  return { contract: candidate.contract.name, event: 'question', question };
}
