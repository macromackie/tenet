/** Turns a settled job into the outcome its caller gets. */
import { Option } from 'effect';
import type { AgentFailure, AgentOutcome } from '../protocol/index.mts';
import type { ActiveJob } from './session/index.mts';
import type { Transcript } from './store/index.mts';

/** Input of `readOutcome`. */
type ReadFailureInput = { readonly job: ActiveJob; readonly transcript: Transcript };

function readFailure({ job, transcript }: ReadFailureInput): AgentFailure {
  const recorded = job.readFailure();

  if (Option.isSome(recorded)) {
    return recorded.value;
  }

  if (Option.isSome(transcript.lastError)) {
    return { kind: 'provider', message: transcript.lastError.value };
  }

  return { kind: 'no_submission', message: 'the job ended without a valid submission' };
}

/** The submission with its cost, turns, and token usage, or the reason there is none. */
export function readOutcome(input: ReadFailureInput): AgentOutcome {
  const costUsd = input.job.readCostUsd();
  const usage = input.job.readUsage();
  const { submitted, turns } = input.transcript;

  if (Option.isSome(submitted)) {
    return { costUsd, submitted: submitted.value, turns: turns.length, usage };
  }

  const recordedTurns = input.job.readTurns();
  const totalTurns = Math.max(recordedTurns, turns.length);

  return { costUsd, failed: readFailure(input), turns: totalTurns, usage };
}
