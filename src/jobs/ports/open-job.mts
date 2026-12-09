/** The frame every model-capable job runs in: the sandbox test, the ports, the cancel and the cleanup. */
import { env } from 'node:process';
import { Duration, Effect, Option, Result } from 'effect';
import { settle } from '../../cases/index.mts';
import { type Emit, type JobError, type Request, waitForAbort } from '../../protocol/index.mts';
import { assertSandboxAvailable, type ViewKind } from '../../sandbox/index.mts';
import { createTraceCollector, type TraceCollector, writeTraceFile } from '../trace/index.mts';
import { type OpenedPorts, openPorts } from './build-ports.mts';
import { createTimeBudget } from './create-time-budget.mts';
import type { Ports } from './types.mts';

/** Input of the work a job does once its ports are open. */
export type JobWorkInput = { readonly ports: Ports };

/** Input of `openJob`. `runWork` resolves with the error the job ends with, or none. */
type OpenJobInput = {
  readonly emit: Emit;
  readonly flushEvents?: () => Promise<void>;
  readonly request: Request;
  readonly runWork: (input: JobWorkInput) => Promise<Option.Option<JobError>>;
  readonly signal: AbortSignal;
};

/** How a job ended: its cost, its request count and its error, left out when the job succeeded. */
export type JobEnding = { readonly costUsd: number; readonly error?: JobError; readonly requests: number };

type RunUntilAbortInput = Pick<OpenJobInput, 'emit' | 'runWork' | 'signal'> & {
  readonly hardController: AbortController;
  readonly hardLimitMs: Option.Option<number>;
  readonly opened: OpenedPorts;
  readonly trace: TraceCollector;
};

type WaitForHardLimitInput = Readonly<{ hardController: AbortController; hardLimitMs: Option.Option<number> }>;

function waitForHardLimit({ hardController, hardLimitMs }: WaitForHardLimitInput): Effect.Effect<Option.Option<JobError>> {
  if (Option.isNone(hardLimitMs)) {
    return Effect.never;
  }

  const delay = Duration.millis(hardLimitMs.value);
  const sleep = Effect.sleep(delay);
  const none = Option.none<JobError>();

  const abortOnLimit = Effect.sync(() => {
    hardController.abort();
  });

  const timed = Effect.andThen(sleep, abortOnLimit);

  return Effect.as(timed, none);
}

type FlushTraceInput = Readonly<{ emit: Emit; trace: TraceCollector }>;

type SaveTraceInput = Readonly<{ path: string; trace: TraceCollector }>;

async function saveTraceToDisk({ path, trace }: SaveTraceInput): Promise<void> {
  const spans = trace.readSpans();

  async function saveTrace(): Promise<void> {
    await writeTraceFile({ path, spans });
  }

  await settle({ run: saveTrace });
}

async function flushTrace({ emit, trace }: FlushTraceInput): Promise<void> {
  const stages = trace.summarizeStages();

  if (stages.length > 0) {
    emit({ event: 'timing', stages });
  }

  const tracePath = env['TENET_TRACE'];

  if (tracePath !== undefined && tracePath.length > 0) {
    await saveTraceToDisk({ path: tracePath, trace });
  }
}

type WaitForStopInput = WaitForHardLimitInput & Readonly<{ signal: AbortSignal }>;

function buildStopEffect({ hardController, hardLimitMs, signal }: WaitForStopInput): Effect.Effect<Option.Option<JobError>> {
  const none = Option.none<JobError>();
  const abortWait = waitForAbort({ signal });
  const aborted = Effect.as(abortWait, none);
  const timedOut = waitForHardLimit({ hardController, hardLimitMs });

  return Effect.raceFirst(aborted, timedOut);
}

/**
 * Runs the work until it ends or the job is cancelled, and closes the ports in either case. Work that fails ends the
 * race too, so its failure ends the job instead of leaving it waiting for a cancel that never comes.
 */
async function runUntilAbort({ emit, hardController, hardLimitMs, opened, runWork, signal, trace }: RunUntilAbortInput): Promise<Option.Option<JobError>> {
  async function executeWork(): Promise<Option.Option<JobError>> {
    return await runWork({ ports: opened.ports });
  }

  const working = Effect.promise(async () => await trace.run({ run: executeWork }));

  const closing = Effect.promise(async () => {
    await flushTrace({ emit, trace });
    await opened.close();
  });

  const stopped = buildStopEffect({ hardController, hardLimitMs, signal });
  const raced = Effect.raceFirst(working, stopped);
  const closed = Effect.ensuring(raced, closing);

  return await Effect.runPromise(closed);
}

type FinishJobInput = Readonly<{ error: Option.Option<JobError>; spent: { readonly costUsd: number; readonly requests: number } }>;

function finishJob({ error, spent }: FinishJobInput): JobEnding {
  if (Option.isNone(error)) {
    return spent;
  }

  return { ...spent, error: error.value };
}

type ReadHardLimitInput = Readonly<{ request: Request }>;

function readHardLimit({ request }: ReadHardLimitInput): Option.Option<number> {
  const timeLimitSeconds = Option.fromUndefinedOr(request.settings.time_limit_seconds);

  return createTimeBudget({ timeLimitSeconds }).readHardLimitMs();
}

type RunTrackedJobInput = Pick<OpenJobInput, 'emit' | 'flushEvents' | 'request' | 'runWork' | 'signal'> & Readonly<{ view: ViewKind }>;

async function runTrackedJob({ emit, flushEvents, request, runWork, signal, view }: RunTrackedJobInput): Promise<JobEnding> {
  const trace = createTraceCollector();
  const hardController = new AbortController();
  const jobSignal = AbortSignal.any([signal, hardController.signal]);
  const hardLimitMs = readHardLimit({ request });
  const opened = await openPorts({ emit, ...(flushEvents !== undefined && { flushEvents }), request, signal: jobSignal, view });
  const error = await runUntilAbort({ emit, hardController, hardLimitMs, opened, runWork, signal, trace });
  const spent = opened.readSpend();

  return finishJob({ error, spent });
}

/**
 * Tests the sandbox before anything else, so a machine that cannot isolate a command fails with
 * `sandbox_unavailable` before any model request. Then opens the ports, runs the work until it ends or the job is
 * cancelled, and closes the ports in either case.
 */
export async function openJob({ emit, flushEvents, request, runWork, signal }: OpenJobInput): Promise<JobEnding> {
  const preflight = await settle({ run: assertSandboxAvailable });

  if (Result.isFailure(preflight)) {
    return { costUsd: 0, error: { code: 'sandbox_unavailable', message: preflight.failure.message }, requests: 0 };
  }

  return await runTrackedJob({ emit, ...(flushEvents !== undefined && { flushEvents }), request, runWork, signal, view: preflight.success.view });
}
