/** Runs candidate checks three times on screened cases, drops false alarms, and grades scripts alone. */

import { Option } from 'effect';
import { readAssetHashes, readContractPath } from '../cases/index.mts';
import type { CheckEntry, ExamResult } from '../protocol/index.mts';
import { buildExamined } from './build-examined.mts';
import { isExpectedAnswer } from './is-expected-answer.mts';
import { readScriptState } from './read-script-state.mts';
import { runCandidates } from './run-candidates.mts';
import { selectListed } from './select-listed.mts';
import type { Attempt, CaseRuns, RunScriptExamInput, ScriptAnswer, ScriptExam } from './types.mts';

/** Input of `hashCandidateChecks`. */
type HashCandidateChecksInput = Pick<RunScriptExamInput, 'checks' | 'contract' | 'root'>;

/** Reads every file hash under `assets/checks/` and binds them to each candidate check. */
async function hashCandidateChecks({ checks, contract, root }: HashCandidateChecksInput): Promise<RunScriptExamInput['checks']> {
  const assets = readContractPath({ contract, path: 'assets', root });
  const hashes = await readAssetHashes({ assets, folders: ['checks'] });
  // ast-grep-ignore: object-from-entries-typescript -- The receipt format keeps a check's files as a plain object.
  const files = Object.fromEntries(hashes);

  return checks.map((check) => ({ files, run: check.run }));
}

/** Input of `readScriptAnswers`. */
type ReadScriptAnswersInput = { readonly caseRuns: readonly CaseRuns[]; readonly listed: readonly CheckEntry[] };

/** Gives each case the state of its listed checks only, in each round. A dropped check has no say. */
function readScriptAnswers({ caseRuns, listed }: ReadScriptAnswersInput): readonly ScriptAnswer[] {
  return caseRuns.map(({ case: exam, rounds }) => {
    const states = rounds.map((round) => {
      const own = round.filter((paired) => listed.includes(paired.check)).map((paired) => paired.run);

      return readScriptState({ runs: own });
    });

    return { case: exam, states };
  });
}

/** Input of `gradeScript`. */
type GradeScriptInput = { readonly answers: readonly ScriptAnswer[] };

/** Records the three answers of every case. The script passes when every answer is the expected one. */
function gradeScript({ answers }: GradeScriptInput): Attempt {
  const results = answers.map(
    ({ case: exam, states }): ExamResult => ({ by: 'script', case: exam.name, expected: exam.expected, got: states }),
  );

  const passed = results.every((result) => isExpectedAnswer({ result }));

  return { cut: Option.none(), hasPassed: passed, results };
}

/**
 * Runs every candidate check three times on every screened case, drops false alarms, and grades scripts alone. Each
 * check's `files` is what the gate hashed under `assets/checks/`, whatever the keeper claimed.
 */
export async function runScriptExam(input: RunScriptExamInput): Promise<ScriptExam> {
  const { casesHash, clause, contract, models, root, runChecks, screened, sentence } = input;
  const checks = await hashCandidateChecks({ checks: input.checks, contract, root });
  const caseRuns = await runCandidates({ cases: screened.accepted, checks, clause, root, runChecks });
  const selected = selectListed({ caseRuns, checks, clause });
  const answers = readScriptAnswers({ caseRuns, listed: selected.listed });
  const attempt = gradeScript({ answers });
  const exam = { casesHash, clause, contract, models, root, sentence };

  if (attempt.hasPassed) {
    return { answers, examined: buildExamined({ answers, attempt, exam, rejected: screened.rejected, selected, settledBy: 'script' }), selected };
  }

  return { answers, examined: buildExamined({ answers, attempt, exam, rejected: screened.rejected, selected, settledBy: 'none' }), selected };
}
