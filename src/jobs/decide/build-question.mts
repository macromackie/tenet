/** The questions the decision pipeline raises for a person. */
import { Option } from 'effect';
import { deriveQuestionId, type Finding, type Question } from '../../protocol/index.mts';

/** The kinds of question a check raises. */
export type CheckQuestionKind = 'behavior_change' | 'disagreement' | 'failing_derived';

/** The options a person is offered for each kind. */
const OPTIONS = {
  behavior_change: [
    { effect: { do: 'drop' }, key: 'y', label: 'intended: drop the clause' },
    { effect: { do: 'fix' }, key: 'n', label: 'not intended: restore the old behavior' },
  ],
  disagreement: [
    { effect: { do: 'fix' }, key: 'y', label: 'a bug: fix the code' },
    { effect: { do: 'note', text: 'A person judged the reported violation intended.' }, key: 'n', label: 'intended: tell the keeper' },
  ],
  failing_derived: [
    { effect: { do: 'fix' }, key: 'y', label: 'the code is wrong: fix it' },
    { effect: { do: 'drop' }, key: 'n', label: 'the clause is wrong: drop it' },
  ],
} as const satisfies Readonly<Record<CheckQuestionKind, Question['options']>>;

/** Who asks each kind: the keeper reports a changed behavior, the examiner a violation it did not confirm. */
const ASKED_BY = {
  behavior_change: 'keeper',
  disagreement: 'examiner',
  failing_derived: 'examiner',
} as const satisfies Readonly<Record<CheckQuestionKind, Question['asked_by']>>;

/** Input of `buildQuestion`. `finding` locates the question in the code, when one is known. */
type BuildQuestionInput = {
  readonly clause: string;
  readonly detail: string;
  readonly finding: Option.Option<Finding>;
  readonly kind: CheckQuestionKind;
  readonly text: string;
};

/** Builds a question about one clause, with its id derived from its kind, clause and text. */
export function buildQuestion({ clause, detail, finding, kind, text }: BuildQuestionInput): Question {
  const id = deriveQuestionId({ clause, kind, text });
  const question: Question = { asked_by: ASKED_BY[kind], clause, detail, id, kind, options: OPTIONS[kind], text };

  if (Option.isNone(finding)) {
    return question;
  }

  return { ...question, line: finding.value.line, path: finding.value.path };
}
