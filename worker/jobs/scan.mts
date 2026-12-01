/** The `scan` job. */
import type { Option } from 'effect';
import type { JobError } from '../protocol/index.mts';
import type { HandleInput, JobResult } from './handle.mts';
import { type LeadWorkInput, openLeadJob, scanProject } from './lead/index.mts';

/** Input of `handleScan`: the input of its job handler. */
type HandleScanInput = HandleInput<'scan'>;

/**
 * Runs one `scan` job: sorts the named paths into pieces, drafts a contract for each piece with none, examines every
 * clause with no exam, and decides those clauses on today's code. The sandbox is tested first.
 */
export async function handleScan({ emit, request, signal }: HandleScanInput): Promise<JobResult> {
  async function runLead(input: LeadWorkInput): Promise<Option.Option<JobError>> {
    return await scanProject({ ...input, request });
  }

  return await openLeadJob({ emit, request, runLead, signal });
}
