/** Ends a job: its outcome, and its recording when the run records. */
import { Option } from 'effect';
import type { AgentInput, AgentOutcome } from '../protocol/index.mts';
import type { JobKey } from './job-keys.mts';
import { readOutcome } from './read-outcome.mts';
import { writeRecording } from './recording/index.mts';
import type { ActiveJob } from './session/index.mts';
import type { Transcript } from './store/index.mts';

/** Input of `settleAgentJob`. */
type SettleAgentJobInput = {
  readonly input: AgentInput;
  readonly job: ActiveJob;
  readonly key: JobKey;
  readonly record: Option.Option<string>;
  readonly transcript: Transcript;
};

/** Returns the job's outcome. A submitted job with a record folder also writes its recording. */
export async function settleAgentJob({ input, job, key, record, transcript }: SettleAgentJobInput): Promise<AgentOutcome> {
  const outcome = readOutcome({ job, transcript });

  if ('submitted' in outcome && Option.isSome(record)) {
    await writeRecording({ folder: record.value, input, model: input.model, ordinal: key.ordinal, turns: transcript.turns });
  }

  return outcome;
}
