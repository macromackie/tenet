/** Reads what one fake agent job was started with, for the examiner tests. */

import { Option } from 'effect';
import type { AgentInput } from 'tenet/protocol';
import type { FakeAgent } from './build-fake-agent.mts';

/** Input of `readJob`. */
type ReadJobInput = { readonly agent: FakeAgent };

/** The fields of a job that say where it runs and as whom. */
type JobFields = Pick<AgentInput, 'conversation' | 'fork' | 'job' | 'model' | 'role'>;

/** The first job's fields and its whole prompt: the instructions, then the message. Empty when no job ran. */
type ReadJob = { readonly fields: Partial<JobFields>; readonly prompt: string };

/** Reads the first job the fake runtime ran. */
export function readJob({ agent }: ReadJobInput): ReadJob {
  const [first] = agent.inputs;
  const input = Option.fromUndefinedOr(first);

  if (Option.isNone(input)) {
    return { fields: {}, prompt: '' };
  }

  const { conversation, fork, instructions, job, message, model, role } = input.value;

  return { fields: { conversation, fork, job, model, role }, prompt: `${instructions}\n${message}` };
}
