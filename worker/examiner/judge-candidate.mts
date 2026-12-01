/** Judges one candidate bug as the second reader, with one examiner job. */

import { Result } from 'effect';
import type { AgentFailure, SecondReading } from '../protocol/index.mts';
import { buildEvidenceLines } from './build-evidence-lines.mts';
import { buildVerdictSubmit } from './build-verdict-submit.mts';
import { runExaminerJob, type ReadSubmittedInput } from './run-examiner-job.mts';
import { SECOND_READ_INSTRUCTIONS } from './second-read-instructions.mts';
import type { JudgeCandidateInput } from './types.mts';
import { decodeVerdictSubmission } from './verdict-submission.mts';

/** Input of `readSecondReading`: the input of the examiner job's `readSubmitted` port. */
type ReadSecondReadingInput = ReadSubmittedInput;

/** The verdict the second reader submitted, which its submit tool has accepted. */
function readSecondReading({ submitted }: ReadSecondReadingInput): SecondReading {
  const decoded = decodeVerdictSubmission(submitted);
  const { verdict, why } = Result.getOrThrow(decoded);

  return { verdict, why: why.trim() };
}

/**
 * Runs one examiner job that judges a reported violation, and returns its verdict or why the job failed. The verdict
 * is `bug` when the code breaks what the clause's source asks for, `intended` when the clause is wrong or too broad,
 * and `unclear` when the evidence does not settle it. A stated or pack clause wins by definition, so it is never
 * `intended`. The model may read any project file.
 */
export async function judgeCandidate({ candidate, read, runAgent, settings }: JudgeCandidateInput): Promise<AgentFailure | SecondReading> {
  const { clause, contract } = candidate;
  const lines = buildEvidenceLines({ candidate });
  const submit = buildVerdictSubmit({ clause });

  return await runExaminerJob({
    clause,
    contract,
    instructions: SECOND_READ_INSTRUCTIONS,
    job: `second-read-${clause.id}`,
    lines,
    readSubmitted: readSecondReading,
    runAgent,
    settings,
    submit,
    task: 'Judge this candidate bug.',
    tools: [read],
  });
}
