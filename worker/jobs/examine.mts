/** The `examine` job. */
import { runContractExams } from './exam/index.mts';
import type { HandleInput, JobResult } from './handle.mts';
import { openSelectedJob, type SelectedWorkInput } from './ports/index.mts';

/** Input of `handleExamine`: the input of its job handler. */
type HandleExamineInput = HandleInput<'examine'>;

/** Input of `runExams`: the input of the job's `runSelected` port. */
type RunExamsInput = SelectedWorkInput;

/**
 * Runs one `examine` job: runs the gate on the clauses the payload lists, sharpening first when `sharpen` is true, and
 * emits a `receipt` event for each. The sandbox is tested first.
 */
export async function handleExamine({ emit, request, signal }: HandleExamineInput): Promise<JobResult> {
  const { sharpen } = request.payload;

  async function runExams({ ports, selected }: RunExamsInput): Promise<void> {
    await runContractExams({ feedback: [], listedFirst: [], ports, selected, shouldSharpen: sharpen });
  }

  return await openSelectedJob({ emit, request, runSelected: runExams, signal });
}
