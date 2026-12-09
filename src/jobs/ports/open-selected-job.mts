/** The frame of a job that works on the clauses its payload selects: `check` and `examine`. */
import { Option, Result } from 'effect';
import type { Emit, JobError, Request } from '../../protocol/index.mts';
import { type JobEnding, type JobWorkInput, openJob } from './open-job.mts';
import { readSelection, type Selected } from './read-selection.mts';
import type { Ports } from './types.mts';

/** Input of the work on the selected clauses. */
export type SelectedWorkInput = { readonly ports: Ports; readonly selected: readonly Selected[] };

/** Input of `openSelectedJob`. */
type OpenSelectedJobInput = {
  readonly emit: Emit;
  readonly flushEvents?: () => Promise<void>;
  readonly request: Request<'check'> | Request<'examine'>;
  readonly runSelected: (input: SelectedWorkInput) => Promise<void>;
  readonly signal: AbortSignal;
};

/** Input of `runWork`: the input of the job's `runWork` port. */
type RunWorkInput = JobWorkInput;

/**
 * Matches the payload's selection to the request's contracts, and ends the job with `bad_request` when it names
 * something the request does not hold. Otherwise runs the work on the selected clauses in the frame of `openJob`.
 */
export async function openSelectedJob({ emit, flushEvents, request, runSelected, signal }: OpenSelectedJobInput): Promise<JobEnding> {
  const selection = readSelection({ contracts: request.contracts, selection: request.payload.clauses });

  if (Result.isFailure(selection)) {
    return { costUsd: 0, error: selection.failure, requests: 0 };
  }

  const selected = selection.success;

  async function runWork({ ports }: RunWorkInput): Promise<Option.Option<JobError>> {
    await runSelected({ ports, selected });

    return Option.none();
  }

  return await openJob({ emit, ...(flushEvents !== undefined && { flushEvents }), request, runWork, signal });
}
