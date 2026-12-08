/** Grades a keeper's reading exam on screened cases. */

import { Option } from 'effect';
import type { ReceiptEntry } from '../protocol/index.mts';
import { buildExamined, type BuildExaminedInput } from './build-examined.mts';
import { gradeReading } from './grade-reading.mts';
import { isSelfGraded } from './is-self-graded.mts';
import type { ExamContext, Examined, RunReadingExamInput } from './types.mts';

type RefuseSelfGradedInput = Omit<BuildExaminedInput, 'attempt' | 'settledBy'>;

function refuseSelfGraded({ exam, rejected, selected }: RefuseSelfGradedInput): Examined {
  const entry: ReceiptEntry = { checks: selected.listed, sentence: exam.sentence, settled_by: 'none' };

  return { cut: Option.none(), dropped: selected.dropped, entry, feedback: selected.feedback, refusal: Option.some('same_models'), rejectedCases: rejected };
}

/**
 * Examines the keeper's reading on screened cases, reusing surviving script answers where listed checks already
 * answered every repeat as `violated`. Refuses when the examiner is the keeper.
 */
export async function runReadingExam(input: RunReadingExamInput): Promise<Examined> {
  const { answers, casesHash, clause, contract, models, read, root, screened, selected, sentence } = input;
  const exam: ExamContext = { casesHash, clause, contract, models, root, sentence };
  const base = { answers, exam, rejected: screened.rejected, selected };

  if (isSelfGraded({ contract, models, needsReading: true })) {
    return refuseSelfGraded(base);
  }

  const reading = await gradeReading({ answers, clause, contract, read, root });

  if (!reading.hasPassed) {
    return buildExamined({ ...base, attempt: reading, settledBy: 'none' });
  }

  return buildExamined({ ...base, attempt: reading, settledBy: 'reading' });
}
