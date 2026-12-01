/** The `fix` job. */
import type { Option } from 'effect';
import type { JobError } from '../protocol/index.mts';
import type { HandleInput, JobResult } from './handle.mts';
import { repairViolations, type LeadWorkInput, openLeadJob } from './lead/index.mts';

/** Input of `handleFix`: the input of its job handler. */
type HandleFixInput = HandleInput<'fix'>;

/**
 * Runs one `fix` job: the lead repairs the violated clauses the payload names, and each fix that every affected keeper
 * and the fixed suite accept is one `patch` event. The sandbox is tested first.
 */
export async function handleFix({ emit, request, signal }: HandleFixInput): Promise<JobResult> {
  async function runLead(input: LeadWorkInput): Promise<Option.Option<JobError>> {
    return await repairViolations({ ...input, request });
  }

  return await openLeadJob({ emit, request, runLead, signal });
}
