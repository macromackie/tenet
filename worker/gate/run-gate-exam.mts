/** The exam of one clause: the one gate a keeper passes before its verdict on that clause counts. */

import { Option } from 'effect';
import type { ReceiptEntry } from '../protocol/index.mts';
import { classifyCases } from './classify-cases.mts';
import { STALE_CASE_WHY } from './constants.mts';
import { isSelfGraded } from './is-self-graded.mts';
import { readMissingKinds } from './read-missing-kinds.mts';
import { runExam } from './run-exam.mts';
import type { Examined, ExamineInput, Refusal, RejectedCase } from './types.mts';

type RefuseInput = {
  readonly exam: ExamineInput;
  readonly refusal: Refusal;
  readonly rejected: readonly RejectedCase[];
};

/** An exam that does not run leaves the clause unsettled, with no checks and no exam. */
function refuse({ exam, refusal, rejected }: RefuseInput): Examined {
  const entry: ReceiptEntry = { checks: [], sentence: exam.sentence, settled_by: 'none' };

  return { cut: Option.none(), dropped: [], entry, feedback: [], refusal: Option.some(refusal), rejectedCases: rejected };
}

/**
 * Examines the keeper on one clause. A stale case voids the exam. An exam that lacks a needed kind, or whose
 * examiner is the keeper, does not run. Otherwise every candidate check runs three times on every case, false alarms are
 * dropped, and the clause is settled by script, by reading, or not at all.
 */
export async function runGateExam(exam: ExamineInput): Promise<Examined> {
  const { accepted, rejected, stale } = await classifyCases({ ...exam, cases: exam.cases.cases });

  if (Option.isSome(stale)) {
    return refuse({ exam, refusal: 'stale_case', rejected: [...rejected, { name: stale.value.name, why: STALE_CASE_WHY }] });
  }

  if (readMissingKinds({ cases: accepted }).length > 0) {
    return refuse({ exam, refusal: 'missing_kind', rejected });
  }

  if (isSelfGraded({ contract: exam.contract, models: exam.models, needsReading: false })) {
    return refuse({ exam, refusal: 'same_models', rejected });
  }

  return await runExam({ accepted, exam, rejected });
}
