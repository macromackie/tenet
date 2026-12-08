/** Running one job via the context's `JobRunner` and applying its streamed events in strict FIFO order. */
import { Effect, Result } from 'effect';
import { settle } from '../cases/index.mts';
import { prepareStateDirectory } from '../contracts/index.mts';
import type { Event, Request } from '../protocol/index.mts';
import { canCallModel } from './can-call-model.mts';
import { buildDocumentFailure, buildFailure, REPORT_BUG } from './failure/index.mts';
import { applyFoldEvent, type FoldHandle } from './fold/index.mts';
import type { ProgressSink } from './types.mts';

/** Input of `runEngineJob`. */
type RunEngineJobInput = Readonly<{
  fold: FoldHandle;
  request: Request;
  signal: AbortSignal;
  sink: ProgressSink;
}>;

type EventQueue = Readonly<{
  drain: () => Promise<void>;
  enqueue: (event: Event) => void;
}>;

type CreateEventQueueInput = Readonly<{
  fold: FoldHandle;
  jobController: AbortController;
  sink: ProgressSink;
}>;

type ExecutePreparedInput = Readonly<{
  fold: FoldHandle;
  request: Request;
  signal: AbortSignal;
  sink: ProgressSink;
}>;

type Waiter = () => void;

function advanceLoop(): void {
  // Loop advances by popping from `buffered` in `applyNextBuffered`.
}

function createEventQueue({ fold, jobController, sink }: CreateEventQueueInput): EventQueue {
  const buffered: Event[] = [];
  const drainingFlags: boolean[] = [false];
  const waiters: Waiter[] = [];

  async function applyNextBuffered(): Promise<void> {
    const next = buffered.shift();

    if (next === undefined || fold.isBroken()) {
      return;
    }

    await applyFoldEvent({ event: next, fold, sink });

    if (fold.isBroken() && !jobController.signal.aborted) {
      jobController.abort();
    }
  }

  function buildBody(): Effect.Effect<void> {
    return Effect.promise(async () => await applyNextBuffered());
  }

  function hasBufferedEvents(): boolean {
    return buffered.length > 0;
  }

  async function processNext(): Promise<void> {
    if (drainingFlags[0] === true) {
      return;
    }

    drainingFlags.splice(0, 1, true);

    const drainLoop = Effect.whileLoop({ body: buildBody, step: advanceLoop, while: hasBufferedEvents });

    await Effect.runPromise(drainLoop);
    drainingFlags.splice(0, 1, false);

    for (const resume of waiters.splice(0)) {
      resume();
    }
  }

  function enqueue(event: Event): void {
    buffered.push(event);
    void processNext();
  }

  async function drain(): Promise<void> {
    if (drainingFlags[0] !== true && buffered.length === 0) {
      return;
    }

    const waiting = Effect.callback<boolean>((resume) => {
      waiters.push(() => {
        const done = Effect.succeed(true);

        resume(done);
      });
    });

    await Effect.runPromise(waiting);
  }

  return { drain, enqueue };
}

type InvokeRunnerInput = Readonly<{
  emit: (event: Event) => void;
  fold: FoldHandle;
  request: Request;
  signal: AbortSignal;
}>;

async function invokeRunner({ emit, fold, request, signal }: InvokeRunnerInput): Promise<void> {
  const allowModel = fold.context.environment.hasModelKey && canCallModel({ request });

  async function runRunner(): Promise<void> {
    await fold.context.runner({
      allowModel,
      emit,
      environment: fold.context.environment,
      request,
      signal,
    });
  }

  const outcome = await settle({ run: runRunner });

  if (Result.isFailure(outcome)) {
    const failure = buildFailure({ code: 'worker_broken', help: REPORT_BUG, message: outcome.failure.message });

    fold.fail({ failure });
  }
}

async function executePreparedJob({ fold, request, signal, sink }: ExecutePreparedInput): Promise<void> {
  const jobController = new AbortController();

  function onExternalAbort(): void {
    fold.markCancelled();
    jobController.abort();
  }

  signal.addEventListener('abort', () => onExternalAbort(), { once: true });

  const eventQueue = createEventQueue({ fold, jobController, sink });

  await invokeRunner({ emit: eventQueue.enqueue, fold, request, signal: jobController.signal });
  await eventQueue.drain();
}

/**
 * Prepares the state directory and runs one job in-process, applying every streamed event to disk in strict FIFO order
 * as it arrives. Cancellation stops the job and drains already-emitted events before returning.
 */
export async function runEngineJob({ fold, request, signal, sink }: RunEngineJobInput): Promise<void> {
  if (signal.aborted) {
    fold.markCancelled();

    return;
  }

  const prepared = await prepareStateDirectory({ state: fold.context.project.state });

  if (Result.isFailure(prepared)) {
    const failure = buildDocumentFailure({ problem: prepared.failure });

    fold.fail({ failure });

    return;
  }

  await executePreparedJob({ fold, request, signal, sink });
}
