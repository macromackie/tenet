/** Runs the exam of one clause once its cases are screened and its models checked. */

import { readAssetHashes, readContractPath } from '../cases/index.mts';
import type { Case } from '../protocol/index.mts';
import { readScriptAnswers } from './read-script-answers.mts';
import { runCandidates } from './run-candidates.mts';
import { selectListed } from './select-listed.mts';
import { settleExam } from './settle-exam.mts';
import type { Examined, ExamineInput, RejectedCase } from './types.mts';

/** Input of `runExam`. `accepted` holds the cases the gate counts. */
type RunExamInput = {
  readonly accepted: readonly Case[];
  readonly exam: ExamineInput;
  readonly rejected: readonly RejectedCase[];
};

/**
 * Runs every candidate check three times on every counted case, drops the false alarms, and settles the clause. Each
 * check's `files` is what the gate hashed under `assets/checks/`, whatever the keeper claimed.
 */
export async function runExam({ accepted, exam, rejected }: RunExamInput): Promise<Examined> {
  const { clause, contract, root, runChecks } = exam;
  const assets = readContractPath({ contract, path: 'assets', root });
  const hashes = await readAssetHashes({ assets, folders: ['checks'] });
  // ast-grep-ignore: object-from-entries-typescript -- The receipt format keeps a check's files as a plain object.
  const files = Object.fromEntries(hashes);
  const checks = exam.checks.map((check) => ({ files, run: check.run }));
  const caseRuns = await runCandidates({ cases: accepted, checks, clause, root, runChecks });
  const selected = selectListed({ caseRuns, checks, clause });
  const answers = readScriptAnswers({ caseRuns, listed: selected.listed });

  return await settleExam({ answers, exam, rejected, selected });
}
