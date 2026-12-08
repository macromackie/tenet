/** Building a report `Failure` from a worker `JobError`. */
import type { JobError } from '../../protocol/index.mts';
import type { Failure } from '../../report/index.mts';
import { buildFailure } from './build-failure.mts';
import { REPORT_BUG } from './constants.mts';

/** Input of `buildJobFailure`. */
type BuildJobFailureInput = Readonly<{ error: JobError }>;

const HELP_BY_CODE = {
  bad_request: REPORT_BUG,
  budget: 'Raise the budget with --budget, then run the command again.',
  cancelled: 'Run the command again.',
  internal: REPORT_BUG,
  no_model: 'Set OPENROUTER_API_KEY, then run the command again.',
  protocol: REPORT_BUG,
  provider: 'The model provider failed. Run the command again later.',
  sandbox_unavailable: 'Install bubblewrap 0.7 or later, or run Tenet where Docker is available.',
} as const;

/** Builds a failure for a job that ended with `ok: false`. */
export function buildJobFailure({ error }: BuildJobFailureInput): Failure {
  const help = HELP_BY_CODE[error.code];

  return buildFailure({ code: error.code, help, message: error.message });
}
