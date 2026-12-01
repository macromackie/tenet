/** One worker run: read the request, run its job, and end with one `done` event. */
import type { Readable, Writable } from 'node:stream';
import { Result } from 'effect';
import type { DoneEvent } from '../protocol/index.mts';
import { acceptRequest } from './accept-request.mts';
import type { Handlers } from './handle.mts';
import { type Delivery, openEventWriter } from './open-event-writer.mts';
import { readRequestLine } from './read-request-line.mts';
import { runJob } from './run-job.mts';

/** Input of `runWorker`. */
type RunWorkerInput = {
  readonly handlers: Handlers;
  /** Standard input: the request line, then held open until the CLI asks the job to stop. */
  readonly input: Readable;
  /** Standard output: event lines only. */
  readonly output: Writable;
};

/**
 * Runs one job from the request on `input`, writing its events to `output`. A request that is refused ends at once
 * with a `done` event that carries the error.
 */
export async function runWorker({ handlers, input, output }: RunWorkerInput): Promise<Delivery> {
  const writer = openEventWriter({ output });
  const { closed, line } = await readRequestLine({ input });
  const accepted = acceptRequest({ line });

  if (Result.isFailure(accepted)) {
    const done: DoneEvent = { cost_usd: 0, error: accepted.failure, event: 'done', ok: false, requests: 0 };

    return await writer.finish({ done });
  }

  return await runJob({ handlers, request: accepted.success, signal: closed, writer });
}
