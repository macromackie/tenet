/** Screens the cases and models of an exam once before any script or reading round runs. */

import { Option, Result } from 'effect';
import type { ReceiptEntry } from '../protocol/index.mts';
import { classifyCases } from './classify-cases.mts';
import { STALE_CASE_WHY } from './constants.mts';
import { isSelfGraded } from './is-self-graded.mts';
import { readMissingKinds } from './read-missing-kinds.mts';
import type { Examined, Refusal, RejectedCase, ScreenedExam, ValidateExamInput } from './types.mts';

type RefuseInput = {
  readonly refusal: Refusal;
  readonly rejected: readonly RejectedCase[];
  readonly sentence: string;
};

/** An exam that does not run leaves the clause unsettled, with no checks and no exam. */
function failRefusal({ refusal, rejected, sentence }: RefuseInput): Result.Result<ScreenedExam, Examined> {
  const entry: ReceiptEntry = { checks: [], sentence, settled_by: 'none' };
  const refused: Examined = { cut: Option.none(), dropped: [], entry, feedback: [], refusal: Option.some(refusal), rejectedCases: rejected };

  return Result.fail(refused);
}

/**
 * Validates the cases of an exam once before any script or reading round runs. Refuses when a case is stale, a required
 * kind is missing, or the examiner is the keeper.
 */
export async function validateExam(input: ValidateExamInput): Promise<Result.Result<ScreenedExam, Examined>> {
  const { accepted, rejected, stale } = await classifyCases({ ...input, cases: input.cases.cases });

  if (Option.isSome(stale)) {
    return failRefusal({
      refusal: 'stale_case',
      rejected: [...rejected, { name: stale.value.name, why: STALE_CASE_WHY }],
      sentence: input.sentence,
    });
  }

  if (readMissingKinds({ cases: accepted }).length > 0) {
    return failRefusal({ refusal: 'missing_kind', rejected, sentence: input.sentence });
  }

  if (isSelfGraded({ contract: input.contract, models: input.models, needsReading: false })) {
    return failRefusal({ refusal: 'same_models', rejected, sentence: input.sentence });
  }

  return Result.succeed({ accepted, rejected });
}
