/** The frame every model-capable job runs in: the sandbox test, the ports, the cancel and the cleanup. */
import { Effect, Option, Result } from 'effect';
import { settle } from '../../cases/index.mts';
import type { Emit, JobError, Request } from '../../protocol/index.mts';
import { assertSandboxAvailable } from '../../sandbox/index.mts';
import { type OpenedPorts, openPorts } from './build-ports.mts';
import type { Ports } from './types.mts';

/** Input of the work a job does once its ports are open. */
export type JobWorkInput = { readonly ports: Ports };

/** Input of `openJob`. `runWork` resolves with the error the job ends with, or none. */
type OpenJobInput = {
  readonly emit: Emit;
  readonly request: Request;
  readonly runWork: (input: JobWorkInput) => Promise<Option.Option<JobError>>;
  readonly signal: AbortSignal;
};

/** How a job ended: its cost, its request count and its error, left out when the job succeeded. */
export type JobEnding = { readonly costUsd: number; readonly error?: JobError; readonly requests: number };

/** Input of `waitForAbort`. */
type WaitForAbortInput = { readonly signal: AbortSignal };

/** Resolves with none once the signal aborts. The dispatcher reports the cancel. */
function waitForAbort({ signal }: WaitForAbortInput): Effect.Effect<Option.Option<JobError>> {
  return Effect.callback((resume) => {
    const none = Option.none<JobError>();
    const ended = Effect.succeed(none);

    if (signal.aborted) {
      resume(ended);

      return;
    }

    signal.addEventListener('abort', () => {
      resume(ended);
    });
  });
}

/** Input of `runUntilAbort`. */
type RunUntilAbortInput = Pick<OpenJobInput, 'runWork' | 'signal'> & { readonly opened: OpenedPorts };

/**
 * Runs the work until it ends or the job is cancelled, and closes the ports in either case. Work that fails ends the
 * race too, so its failure ends the job instead of leaving it waiting for a cancel that never comes.
 */
async function runUntilAbort({ opened, runWork, signal }: RunUntilAbortInput): Promise<Option.Option<JobError>> {
  const working = Effect.promise(async () => await runWork({ ports: opened.ports }));
  const closing = Effect.promise(async () => await opened.close());
  const aborted = waitForAbort({ signal });
  const raced = Effect.raceFirst(working, aborted);
  const closed = Effect.ensuring(raced, closing);

  return await Effect.runPromise(closed);
}

/**
 * Tests the sandbox before anything else, so a machine that cannot isolate a command fails with
 * `sandbox_unavailable` before any model request. Then opens the ports, runs the work until it ends or the job is
 * cancelled, and closes the ports in either case.
 */
export async function openJob({ emit, request, runWork, signal }: OpenJobInput): Promise<JobEnding> {
  const preflight = await settle({ run: assertSandboxAvailable });

  if (Result.isFailure(preflight)) {
    return { costUsd: 0, error: { code: 'sandbox_unavailable', message: preflight.failure.message }, requests: 0 };
  }

  const opened = await openPorts({ emit, request, signal, view: preflight.success.view });
  const error = await runUntilAbort({ opened, runWork, signal });
  const spent = opened.readSpend();

  if (Option.isNone(error)) {
    return spent;
  }

  return { ...spent, error: error.value };
}
