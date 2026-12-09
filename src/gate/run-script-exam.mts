/** Runs candidate checks three times on screened cases, drops false alarms, and grades scripts alone. */

import { Option } from 'effect';
import type { CheckEntry, ExamResult } from '../protocol/index.mts';
import { buildExamined } from './build-examined.mts';
import { hashCandidateChecks } from './hash-candidate-checks.mts';
import { isExpectedAnswer } from './is-expected-answer.mts';
import { readCaseDiagnostics } from './read-case-diagnostics.mts';
import { readScriptState } from './read-script-state.mts';
import { runCandidates } from './run-candidates.mts';
import { selectListed } from './select-listed.mts';
import type { Attempt, CaseRuns, RunScriptExamInput, ScriptAnswer, ScriptExam } from './types.mts';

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

function pickSettledBy(hasPassed: boolean): 'none' | 'script' {
  if (hasPassed) {
    return 'script';
  }

  return 'none';
}

type PickDiagnosticChecksInput = Readonly<{ checks: readonly CheckEntry[]; listed: readonly CheckEntry[] }>;

function pickDiagnosticChecks({ checks, listed }: PickDiagnosticChecksInput): readonly CheckEntry[] {
  if (listed.length > 0) {
    return listed;
  }

  return checks;
}

type ReadExamDiagnosticsInput = Readonly<{
  caseRuns: readonly CaseRuns[];
  checks: readonly CheckEntry[];
  listed: readonly CheckEntry[];
}>;

function readExamDiagnostics({ caseRuns, checks, listed }: ReadExamDiagnosticsInput): Readonly<Record<string, string>> {
  const diagnosticChecks = pickDiagnosticChecks({ checks, listed });

  return readCaseDiagnostics({ caseRuns, listed: diagnosticChecks });
}

/**
 * Runs every candidate check three times on every screened case, drops false alarms, and grades scripts alone. Each
 * check's `files` is scoped to the files that check uses plus any shared `checks/lib/` helpers.
 */
export async function runScriptExam(input: RunScriptExamInput): Promise<ScriptExam> {
  const { casesHash, clause, contract, models, root, runChecks, screened, sentence } = input;
  const checks = await hashCandidateChecks({ checks: input.checks, contract, root });
  const caseRuns = await runCandidates({ cases: screened.accepted, checks, clause, root, runChecks });
  const selected = selectListed({ caseRuns, checks, clause });
  const answers = readScriptAnswers({ caseRuns, listed: selected.listed });
  const attempt = gradeScript({ answers });
  const diagnostics = readExamDiagnostics({ caseRuns, checks, listed: selected.listed });
  const settledBy = pickSettledBy(attempt.hasPassed);
  const examined = buildExamined({ answers, attempt, exam: { casesHash, clause, contract, models, root, sentence }, rejected: screened.rejected, selected, settledBy });

  return { answers, diagnostics, examined, selected };
}
