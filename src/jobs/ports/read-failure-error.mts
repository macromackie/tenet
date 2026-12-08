/** The job error an agent failure ends a job with. */
import type { AgentFailure, JobError } from '../../protocol/index.mts';

/** The job error code of each way an agent job can fail. */
const FAILURE_CODES = {
  budget: 'budget',
  cancelled: 'cancelled',
  no_model: 'no_model',
  no_submission: 'internal',
  provider: 'provider',
  replay_missing: 'provider',
} as const satisfies Readonly<Record<AgentFailure['kind'], JobError['code']>>;

/** Input of `readFailureError`. */
type ReadFailureErrorInput = { readonly failure: AgentFailure };

/** The job error of an agent failure, with its message. */
export function readFailureError({ failure }: ReadFailureErrorInput): JobError {
  return { code: FAILURE_CODES[failure.kind], message: failure.message };
}
