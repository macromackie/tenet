/** The `ask` job. */
import type { Option } from 'effect';
import type { JobError } from '../protocol/index.mts';
import { answerQuestion } from './answer/index.mts';
import type { HandleInput, JobResult } from './handle.mts';
import { type JobWorkInput, openJob } from './ports/index.mts';

/** Input of `handleAsk`: the input of its job handler. */
type HandleAskInput = HandleInput<'ask'>;

/** Input of `runWork`: the input of the job's `runWork` port. */
type RunWorkInput = JobWorkInput;

/**
 * Runs one `ask` job: the keeper of the named contract answers the question, or explains the state of its contract
 * when the question is null. The answer is one `answer` event. An ask never changes a contract, so it emits no
 * `contract` event.
 */
export async function handleAsk({ emit, request, signal }: HandleAskInput): Promise<JobResult> {
  const found = request.contracts.find((one) => one.name === request.payload.contract);

  if (found === undefined) {
    const message = `the payload names an unknown contract ${JSON.stringify(request.payload.contract)}`;

    return { costUsd: 0, error: { code: 'bad_request', message }, requests: 0 };
  }

  const contract = found;

  async function runWork({ ports }: RunWorkInput): Promise<Option.Option<JobError>> {
    return await answerQuestion({ contract, ports, request });
  }

  return await openJob({ emit, request, runWork, signal });
}
