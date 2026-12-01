/** The `check` job. */
import { decideContracts } from './decide/index.mts';
import type { HandleInput, JobResult } from './handle.mts';
import { openSelectedJob, type SelectedWorkInput } from './ports/index.mts';

/** Input of `decideSelected`: the input of the job's `runSelected` port. */
type DecideSelectedInput = SelectedWorkInput;

/** Decides the selected clauses. */
async function decideSelected({ ports, selected }: DecideSelectedInput): Promise<void> {
  await decideContracts({ ports, selected });
}

/** Input of `handleCheck`: the input of its job handler. */
type HandleCheckInput = HandleInput<'check'>;

/**
 * Runs one `check` job: decides the clauses the payload lists and emits one `clause` event for each. The sandbox is
 * tested first, and the job ends with what its models spent.
 */
export async function handleCheck({ emit, request, signal }: HandleCheckInput): Promise<JobResult> {
  return await openSelectedJob({ emit, request, runSelected: decideSelected, signal });
}
