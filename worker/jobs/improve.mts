/** The `improve` job. */
import type { Option } from 'effect';
import type { JobError } from '../protocol/index.mts';
import type { HandleInput, JobResult } from './handle.mts';
import { runWeakestImprovement, type LeadWorkInput, openLeadJob } from './lead/index.mts';

/** Input of `handleImprove`: the input of its job handler. */
type HandleImproveInput = HandleInput<'improve'>;

/**
 * Runs one `improve` job: one round of draft, sharpen, examine, find, judge and fix on each piece, weakest first,
 * within the budget, then the one `funnel` event. The sandbox is tested first.
 */
export async function handleImprove({ emit, request, signal }: HandleImproveInput): Promise<JobResult> {
  async function runLead(input: LeadWorkInput): Promise<Option.Option<JobError>> {
    return await runWeakestImprovement({ ...input, request });
  }

  return await openLeadJob({ emit, request, runLead, signal });
}
