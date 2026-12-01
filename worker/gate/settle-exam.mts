/** Decides what settles a clause once its candidate checks have run on every case. */

import { Option } from 'effect';
import type { Exam, ReceiptEntry } from '../protocol/index.mts';
import { gradeReading } from './grade-reading.mts';
import { gradeScript } from './grade-script.mts';
import { isSelfGraded } from './is-self-graded.mts';
import { readFirstFailure } from './read-first-failure.mts';
import type { Attempt, Examined, ExamineInput, Read, RejectedCase, ScriptAnswer, Selected } from './types.mts';

/** Input of `settleExam`. */
type RefuseSelfGradedInput = {
  readonly answers: readonly ScriptAnswer[];
  readonly exam: ExamineInput;
  readonly rejected: readonly RejectedCase[];
  readonly selected: Selected;
};

type BuildExaminedInput = RefuseSelfGradedInput & { readonly attempt: Attempt; readonly settledBy: ReceiptEntry['settled_by'] };

function buildExamined(input: BuildExaminedInput): Examined {
  const { attempt, exam, rejected, selected, settledBy } = input;

  const record: Exam = {
    cases: exam.casesHash,
    examiner: exam.models.examiner,
    keeper: exam.models.keeper,
    passed: settledBy !== 'none',
    results: attempt.results,
  };

  const cases = input.answers.map((answer) => answer.case);
  const firstFailure = readFirstFailure({ attempt, cases, clause: exam.clause });
  const failure = Option.toArray(firstFailure);
  const entry = { checks: selected.listed, exam: record, sentence: exam.sentence, settled_by: settledBy };

  return { cut: attempt.cut, dropped: selected.dropped, entry, feedback: [...selected.feedback, ...failure], refusal: Option.none(), rejectedCases: rejected };
}

function refuseSelfGraded({ exam, rejected, selected }: RefuseSelfGradedInput): Examined {
  const entry: ReceiptEntry = { checks: selected.listed, sentence: exam.sentence, settled_by: 'none' };

  return { cut: Option.none(), dropped: selected.dropped, entry, feedback: selected.feedback, refusal: Option.some('same_models'), rejectedCases: rejected };
}

type SettleByReadingInput = RefuseSelfGradedInput & { readonly read: Read };

async function settleByReading(input: SettleByReadingInput): Promise<Examined> {
  const { answers, exam, read } = input;
  const { clause, contract, root } = exam;
  const reading = await gradeReading({ answers, clause, contract, read, root });

  if (!reading.hasPassed) {
    return buildExamined({ ...input, attempt: reading, settledBy: 'none' });
  }

  return buildExamined({ ...input, attempt: reading, settledBy: 'reading' });
}

/**
 * Settles by script when the listed checks alone pass. Otherwise examines the reading, when one is given and the
 * examiner is not the keeper. When neither passes, `settled_by` is `none` and the exam records the failure.
 */
export async function settleExam(input: RefuseSelfGradedInput): Promise<Examined> {
  const script = gradeScript({ answers: input.answers });
  const { exam } = input;

  if (script.hasPassed) {
    return buildExamined({ ...input, attempt: script, settledBy: 'script' });
  }

  if (exam.read === undefined) {
    return buildExamined({ ...input, attempt: script, settledBy: 'none' });
  }

  if (isSelfGraded({ contract: exam.contract, models: exam.models, needsReading: true })) {
    return refuseSelfGraded(input);
  }

  return await settleByReading({ ...input, read: exam.read });
}
