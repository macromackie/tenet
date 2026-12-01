/** The `require` job. */
import type { Option } from 'effect';
import type { JobError } from '../protocol/index.mts';
import type { HandleInput, JobResult } from './handle.mts';
import { type LeadWorkInput, openLeadJob, requireClause } from './lead/index.mts';

/** Input of `handleRequire`: the input of its job handler. */
type HandleRequireInput = HandleInput<'require'>;

/**
 * Runs one `require` job: the lead places the stated sentence in the contract that fits, a new contract or the notes,
 * or raises a question, and the new clause's keeper sharpens, sits the exam and checks it. The sandbox is tested first.
 */
export async function handleRequire({ emit, request, signal }: HandleRequireInput): Promise<JobResult> {
  async function runLead(input: LeadWorkInput): Promise<Option.Option<JobError>> {
    return await requireClause({ ...input, request });
  }

  return await openLeadJob({ emit, request, runLead, signal });
}
