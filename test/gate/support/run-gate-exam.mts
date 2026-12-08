/** The exam of one clause: the one gate a keeper passes before its verdict on that clause counts. */

import { Result } from 'effect';
import { type Examined, type ExamineInput, runReadingExam, runScriptExam, validateExam } from 'tenet/gate';

/**
 * Examines the keeper on one clause. A stale case voids the exam. An exam that lacks a needed kind, or whose
 * examiner is the keeper, does not run. Otherwise every candidate check runs three times on every case, false alarms are
 * dropped, and the clause is settled by script, by reading, or not at all.
 */
export async function runGateExam(exam: ExamineInput): Promise<Examined> {
  const screened = await validateExam(exam);

  if (Result.isFailure(screened)) {
    return screened.failure;
  }

  const { casesHash, checks, clause, contract, models, read, root, runChecks, sentence } = exam;
  const script = await runScriptExam({ casesHash, checks, clause, contract, models, root, runChecks, screened: screened.success, sentence });

  if (script.examined.entry.settled_by === 'script' || read === undefined) {
    return script.examined;
  }

  return await runReadingExam({
    answers: script.answers,
    casesHash,
    clause,
    contract,
    models,
    read,
    root,
    screened: screened.success,
    selected: script.selected,
    sentence,
  });
}
