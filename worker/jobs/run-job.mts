/** Dispatching a decoded request to its handler, and ending the job with exactly one `done` event. */
import { Effect, Option } from 'effect';
import type { Emit, Job, Request } from '../protocol/index.mts';
import { buildDone, type Settled, type Thrown } from './build-done.mts';
import type { Handle, Handlers, JobResult } from './handle.mts';
import type { Delivery, EventWriter } from './open-event-writer.mts';

/** How long a cancelled handler may take to clean up before the job ends without it. */
const CANCEL_GRACE = '5 seconds';

/** Input of `runJob`. */
type RunJobInput = {
  readonly handlers: Handlers;
  readonly request: Request;
  readonly signal: AbortSignal;
  readonly writer: EventWriter;
};

/** Input of `pickHandler`. */
type PickHandlerInput<Name extends Job> = { readonly handlers: Handlers; readonly job: Name };

/** Input of `settleJob`. */
type SettleJobInput = {
  readonly emit: Emit;
  readonly handle: Handle<Job>;
  readonly request: Request;
  readonly signal: AbortSignal;
};

/** Input of `waitForAbort`. */
type WaitForAbortInput = { readonly signal: AbortSignal };

/** Input of `waitForJob`. */
type WaitForJobInput = { readonly settling: Effect.Effect<Settled>; readonly signal: AbortSignal };

/** Picks the handler of one job. */
function pickHandler<Name extends Job>({ handlers, job }: PickHandlerInput<Name>): Handle<Name> {
  return handlers[job];
}

/** Keeps what a handler threw. */
function keepCause(cause: unknown): Thrown {
  return { cause };
}

/** Runs the handler to its end and records whether the job was cancelled first. */
function settleJob({ emit, handle, request, signal }: SettleJobInput): Effect.Effect<Settled> {
  async function runHandler(): Promise<JobResult> {
    return await handle({ emit, request, signal });
  }

  const running = Effect.tryPromise({ catch: keepCause, try: runHandler });
  const outcomes = Effect.result(running);

  return Effect.map(outcomes, (outcome) => ({ isAborted: signal.aborted, outcome }));
}

/** Waits until the signal aborts. */
function waitForAbort({ signal }: WaitForAbortInput): Effect.Effect<void> {
  return Effect.callback((resume) => {
    if (signal.aborted) {
      resume(Effect.void);

      return;
    }

    signal.addEventListener('abort', () => {
      resume(Effect.void);
    });
  });
}

/** Waits for the handler, but only for the grace period once the job is cancelled. */
function waitForJob({ settling, signal }: WaitForJobInput): Effect.Effect<Option.Option<Settled>> {
  const finished = Effect.map(settling, (settled) => Option.some(settled));
  const aborted = waitForAbort({ signal });
  const grace = Effect.sleep(CANCEL_GRACE);
  const graceOver = Effect.andThen(aborted, grace);
  const nothing = Option.none<Settled>();
  const abandoned = Effect.as(graceOver, nothing);

  return Effect.race(finished, abandoned);
}

/**
 * Runs the handler of the request's job with the writer's `emit` and the signal that aborts when standard input
 * closes, then writes the `done` event from how it ended.
 */
export async function runJob({ handlers, request, signal, writer }: RunJobInput): Promise<Delivery> {
  const handle = pickHandler({ handlers, job: request.job });
  const settling = settleJob({ emit: writer.emit, handle, request, signal });
  const waiting = waitForJob({ settling, signal });
  const finished = await Effect.runPromise(waiting);
  const done = buildDone({ finished });

  return await writer.finish({ done });
}
