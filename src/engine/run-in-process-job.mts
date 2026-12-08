/** Default in-process `JobRunner`: executes handlers from `../jobs/index.mts` with scoped env and cancel grace. */
import { env } from 'node:process';
import { Effect, Option, Result } from 'effect';
import { handlers, type JobResult } from '../jobs/index.mts';
import type { AnyRequest, DoneEvent, Emit, Event, JobError } from '../protocol/index.mts';
import type { EngineEnvironment, RunJobRunnerInput } from './types.mts';

/** Grace period a cancelled in-process job handler gets to clean up before the engine moves on. */
const CANCEL_GRACE = '5 seconds';

const CANCELLED_ERROR = {
  code: 'cancelled',
  message: 'the command was cancelled, so the job stopped',
} as const;

const CONTROL_PATTERN = /\p{Cc}/gv;

const SCOPED_ENV_KEYS = [
  'OPENROUTER_API_KEY',
  'OPENROUTER_BASE_URL',
  'TENET_REPLAY',
  'TENET_SANDBOX',
  'TENET_SANDBOX_IMAGE',
] as const;

type ScopedEnvKey = (typeof SCOPED_ENV_KEYS)[number];
type Thrown = Readonly<{ cause: unknown }>;
type SettledHandler = Readonly<{ isAborted: boolean; outcome: Result.Result<JobResult, Thrown> }>;
type StripControlInput = Readonly<{ text: string }>;
type BuildDoneInput = Readonly<{ finished: Option.Option<SettledHandler> }>;
type BuildFailedDoneInput = Readonly<{ error: JobError; result: Option.Option<JobResult> }>;
type BuildSettledInput = Readonly<{ settled: SettledHandler }>;
type DispatchHandlerInput = Readonly<{ emit: Emit; request: AnyRequest; signal: AbortSignal }>;
type SetEnvValueInput = Readonly<{ key: ScopedEnvKey; value: Option.Option<string> }>;
type WaitForAbortInput = Readonly<{ signal: AbortSignal }>;
type ApplyScopedEnvInput = Readonly<{ allowModel: boolean; environment: EngineEnvironment }>;
type RestoreEnvInput = Readonly<{ previousValues: ReadonlyMap<ScopedEnvKey, Option.Option<string>> }>;
type RunGraceInput = Readonly<{ run: () => Promise<JobResult>; signal: AbortSignal }>;

type WithScopedEnvInput<Output> = Readonly<{
  allowModel: boolean;
  environment: EngineEnvironment;
  run: () => Promise<Output>;
}>;

function stripControl({ text }: StripControlInput): string {
  return text.replace(CONTROL_PATTERN, '');
}

function setEnvValue({ key, value }: SetEnvValueInput): void {
  if (Option.isNone(value)) {
    Reflect.deleteProperty(env, key);

    return;
  }

  Reflect.set(env, key, value.value);
}

function applyScopedEnv({ allowModel, environment }: ApplyScopedEnvInput): void {
  const none = Option.none<string>();

  if (!allowModel) {
    setEnvValue({ key: 'OPENROUTER_API_KEY', value: none });
    setEnvValue({ key: 'OPENROUTER_BASE_URL', value: none });
  }

  const replay = Option.fromUndefinedOr(environment.replay);
  const sandbox = Option.fromUndefinedOr(environment.sandbox);
  const sandboxImage = Option.fromUndefinedOr(environment.sandboxImage);

  setEnvValue({ key: 'TENET_REPLAY', value: replay });
  setEnvValue({ key: 'TENET_SANDBOX', value: sandbox });
  setEnvValue({ key: 'TENET_SANDBOX_IMAGE', value: sandboxImage });
}

function writePreviousEnv({ previousValues }: RestoreEnvInput): void {
  for (const [key, value] of previousValues) {
    setEnvValue({ key, value });
  }
}

async function runWithScopedEnv<Output>({ allowModel, environment, run }: WithScopedEnvInput<Output>): Promise<Output> {
  const previousValues = new Map<ScopedEnvKey, Option.Option<string>>();

  for (const key of SCOPED_ENV_KEYS) {
    const existing = Option.fromUndefinedOr(env[key]);

    previousValues.set(key, existing);
  }

  try {
    applyScopedEnv({ allowModel, environment });

    return await run();
  } finally {
    writePreviousEnv({ previousValues });
  }
}

async function dispatchHandler({ emit, request, signal }: DispatchHandlerInput): Promise<JobResult> {
  switch (request.job) {
    case 'ask': {
      return await handlers.ask({ emit, request, signal });
    }
    case 'check': {
      return await handlers.check({ emit, request, signal });
    }
    case 'examine': {
      return await handlers.examine({ emit, request, signal });
    }
    case 'fix': {
      return await handlers.fix({ emit, request, signal });
    }
    case 'improve': {
      return await handlers.improve({ emit, request, signal });
    }
    case 'require': {
      return await handlers.require({ emit, request, signal });
    }
    case 'scan': {
      return await handlers.scan({ emit, request, signal });
    }
  }
}

function buildFailedDone({ error, result }: BuildFailedDoneInput): DoneEvent {
  const costOption = Option.map(result, (value) => value.costUsd);
  const requestsOption = Option.map(result, (value) => value.requests);
  const costUsd = Option.getOrElse(costOption, () => 0);
  const requests = Option.getOrElse(requestsOption, () => 0);
  const message = stripControl({ text: error.message });

  return { cost_usd: costUsd, error: { code: error.code, message }, event: 'done', ok: false, requests };
}

type ReadThrownMessageInput = Thrown;
type BuildReturnedDoneInput = Readonly<{ returned: JobResult }>;

function readThrownMessage({ cause }: ReadThrownMessageInput): string {
  if (cause instanceof Error) {
    return cause.message;
  }

  return 'the job failed with a value that is not an error';
}

function buildReturnedDone({ returned }: BuildReturnedDoneInput): DoneEvent {
  if (returned.error === undefined) {
    return { cost_usd: returned.costUsd, event: 'done', ok: true, requests: returned.requests };
  }

  const some = Option.some(returned);

  return buildFailedDone({ error: returned.error, result: some });
}

function buildSettledDone({ settled }: BuildSettledInput): DoneEvent {
  if (settled.isAborted) {
    const result = Result.getSuccess(settled.outcome);

    return buildFailedDone({ error: CANCELLED_ERROR, result });
  }

  if (Result.isFailure(settled.outcome)) {
    const message = readThrownMessage(settled.outcome.failure);
    const none = Option.none<JobResult>();

    return buildFailedDone({ error: { code: 'internal', message }, result: none });
  }

  return buildReturnedDone({ returned: settled.outcome.success });
}

function buildDoneEvent({ finished }: BuildDoneInput): DoneEvent {
  if (Option.isNone(finished)) {
    const none = Option.none<JobResult>();

    return buildFailedDone({ error: CANCELLED_ERROR, result: none });
  }

  return buildSettledDone({ settled: finished.value });
}

function waitForAbort({ signal }: WaitForAbortInput): Effect.Effect<void> {
  return Effect.callback((resume) => {
    if (signal.aborted) {
      resume(Effect.void);

      return;
    }

    function handleAbort(): void {
      resume(Effect.void);
    }

    signal.addEventListener('abort', () => handleAbort(), { once: true });
  });
}

function keepThrown(cause: unknown): Thrown {
  return { cause };
}

function buildAbandonedEffect({ signal }: WaitForAbortInput): Effect.Effect<Option.Option<SettledHandler>> {
  const abortWait = waitForAbort({ signal });
  const grace = Effect.sleep(CANCEL_GRACE);
  const graceAfterAbort = Effect.andThen(abortWait, grace);
  const nothing = Option.none<SettledHandler>();

  return Effect.as(graceAfterAbort, nothing);
}

async function runWithCancelGrace({ run, signal }: RunGraceInput): Promise<Option.Option<SettledHandler>> {
  const running = Effect.tryPromise({ catch: keepThrown, try: run });
  const resultEffect = Effect.result(running);
  const settling = Effect.map(resultEffect, (outcome): SettledHandler => ({ isAborted: signal.aborted, outcome }));
  const finishedEffect = Effect.map(settling, (settled) => Option.some(settled));
  const abandonedEffect = buildAbandonedEffect({ signal });
  const raced = Effect.race(finishedEffect, abandonedEffect);

  return await Effect.runPromise(raced);
}

/** Dispatches one request directly to its handler in `../jobs/index.mts` with scoped env and cancel grace. */
export async function runInProcessJob({
  allowModel,
  emit,
  environment,
  request,
  signal,
}: RunJobRunnerInput): Promise<void> {
  const finishedFlags: boolean[] = [false];

  function emitNonDone(event: Event): void {
    if (finishedFlags[0] === true || event.event === 'done') {
      return;
    }

    emit(event);
  }

  async function runDispatch(): Promise<JobResult> {
    return await dispatchHandler({ emit: emitNonDone, request, signal });
  }

  async function executeHandler(): Promise<JobResult> {
    return await runWithScopedEnv({ allowModel, environment, run: runDispatch });
  }

  const finished = await runWithCancelGrace({ run: executeHandler, signal });

  finishedFlags.splice(0, 1, true);

  const done = buildDoneEvent({ finished });

  emit(done);
}
