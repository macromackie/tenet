/** Builds the gate's `Examined` record for script and reading exams. */

import { Option } from 'effect';
import type { Case, Exam, GateFeedback, ReceiptEntry } from '../protocol/index.mts';
import { isExpectedAnswer } from './is-expected-answer.mts';
import type { Attempt, ExamContext, Examined, RejectedCase, ScriptAnswer, Selected } from './types.mts';

/** Input of `readFirstFailure`. `cases` are the counted cases, to name the failed case's kind. */
type ReadFirstFailureInput = { readonly attempt: Attempt; readonly cases: readonly Case[]; readonly clause: string };

/** Names the first failed case, its kind and every answer given on it, or none when every case passed. */
function readFirstFailure({ attempt, cases, clause }: ReadFirstFailureInput): Option.Option<GateFeedback> {
  const found = attempt.results.find((result) => !isExpectedAnswer({ result }));
  const failed = Option.fromNullishOr(found);

  return Option.flatMap(failed, (result) => {
    const exam = cases.find((one) => one.name === result.case);
    const named = Option.fromNullishOr(exam);

    return Option.map(named, (one): GateFeedback => ({ case: result.case, clause, got: result.got, kind: one.kind }));
  });
}

/** Input of `buildExamined`. */
export type BuildExaminedInput = {
  readonly answers: readonly ScriptAnswer[];
  readonly attempt: Attempt;
  readonly exam: ExamContext;
  readonly rejected: readonly RejectedCase[];
  readonly selected: Selected;
  readonly settledBy: ReceiptEntry['settled_by'];
};

/** Builds the gate's `Examined` record from a graded script or reading attempt. */
export function buildExamined(input: BuildExaminedInput): Examined {
  const { attempt, exam, rejected, selected, settledBy } = input;

  const record: Exam = {
    cases: exam.casesHash,
    examiner: exam.models.examiner,
    keeper: exam.models.keeper,
    passed: settledBy !== 'none',
    results: attempt.results,
  };

  const cases = input.answers.map((answer) => answer.case);
  const droppedAllScripts = selected.listed.length === 0 && selected.dropped.length > 0 && attempt.results.every((result) => result.by === 'script');
  const rawFailure = readFirstFailure({ attempt, cases, clause: exam.clause });
  const firstFailure = Option.filter(rawFailure, () => !droppedAllScripts);
  const failure = Option.toArray(firstFailure);
  const entry = { checks: selected.listed, exam: record, sentence: exam.sentence, settled_by: settledBy };

  return { cut: attempt.cut, dropped: selected.dropped, entry, feedback: [...selected.feedback, ...failure], refusal: Option.none(), rejectedCases: rejected };
}
