import { open } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { Effect, Option, Result } from 'effect';
import { convertFailure } from '../../cases/index.mts';
import { killGroup } from './kill-group.mts';
import type { Running, SandboxCommand } from './process-types.mts';
import { readMessage } from './read-message.mts';
import { startChild } from './start-child.mts';
import { stopRun } from './stop-run.mts';

const EXIT_CODE_KEY = '"exit-code"';

/**
 * Input of one host process. Standard output and standard error both go to `outputFile`, in arrival order. When
 * `signal` aborts, the process is stopped at once, as if its wall time had passed. `onStart` is given, as soon as the
 * process exists, the step that kills its whole group and waits for it to exit, so a worker that is stopped by a
 * signal can end the command itself.
 */
type RunProcessInput = Readonly<{
  command: SandboxCommand;
  onStart: (halt: () => Promise<void>) => void;
  outputFile: string;
  signal: AbortSignal;
  wallMs: number;
}>;

/**
 * How a host process ended. `started` is false when bubblewrap failed before the command ran. `failure` holds the
 * reason when the process could not be started at all. A death by signal is reported as 128 plus the signal.
 */
export type ProcessOutcome = Readonly<{
  code: Option.Option<number>;
  failure: Option.Option<string>;
  hasStarted: boolean;
  hasTimedOut: boolean;
  ms: number;
}>;

type Waited = Result.Result<Option.Option<Option.Option<number>>, Error>;
type WaitWithinInput = Readonly<{ running: Running; signal: AbortSignal; wallMs: number }>;
type WaitOrStopInput = WaitWithinInput & Readonly<{ command: SandboxCommand }>;
type Stopped = Option.Option<Option.Option<number>>;
type WaitEnding = Readonly<{ hasTimedOut: boolean; waited: Waited }>;
type BuildOutcomeInput = Readonly<{ command: SandboxCommand; hasTimedOut: boolean; ms: number; status: string; waited: Waited }>;

/** Resolves with none once the signal aborts, and leaves no listener behind. */
function waitForAbort(signal: AbortSignal): Effect.Effect<Stopped> {
  return Effect.callback<Stopped>((resume) => {
    const none: Stopped = Option.none();
    const stopped = Effect.succeed(none);
    const listening = new AbortController();

    if (signal.aborted) {
      resume(stopped);
    }

    signal.addEventListener(
      'abort',
      () => {
        resume(stopped);
      },
      { once: true, signal: listening.signal },
    );

    return Effect.sync(() => {
      listening.abort();
    });
  });
}

async function waitWithin({ running, signal, wallMs }: WaitWithinInput): Promise<Waited> {
  async function readExit(): Promise<Option.Option<number>> {
    return await running.exit;
  }

  const waiting = Effect.tryPromise({ catch: convertFailure, try: readExit });
  const limited = Effect.timeoutOption(waiting, wallMs);
  const aborted = waitForAbort(signal);
  const raced = Effect.race(limited, aborted);
  const settled = Effect.result(raced);

  return await Effect.runPromise(settled);
}

function buildOutcome({ command, ms, status, hasTimedOut, waited }: BuildOutcomeInput): ProcessOutcome {
  if (Result.isFailure(waited)) {
    const message = readMessage(waited.failure);

    return { code: Option.none(), failure: Option.some(message), hasStarted: false, hasTimedOut, ms };
  }

  const code = Option.flatten(waited.success);
  const started = !command.hasStatusFd || status.includes(EXIT_CODE_KEY);

  return { code, failure: Option.none(), hasStarted: started, hasTimedOut, ms };
}

/** Wait for the process up to the wall time or until the signal aborts, and stop it when it runs longer. */
async function waitOrStop({ command, running, signal, wallMs }: WaitOrStopInput): Promise<WaitEnding> {
  const waited = await waitWithin({ running, signal, wallMs });
  const timedOut = Result.isSuccess(waited) && Option.isNone(waited.success);

  if (timedOut) {
    await stopRun({ command, running });
  }

  return { hasTimedOut: timedOut, waited };
}

/**
 * Start a command in its own process group, wait for it up to the wall time or a cancel, and kill the whole group after
 * that.
 */
export async function runProcess({ command, onStart, outputFile, signal, wallMs }: RunProcessInput): Promise<ProcessOutcome> {
  const handle = await open(outputFile, 'w');
  const startedAt = performance.now();
  const running = startChild({ command, handle });

  onStart(async () => {
    await killGroup({ running });
  });

  const { hasTimedOut, waited } = await waitOrStop({ command, running, signal, wallMs });

  await handle.close();

  const endedAt = performance.now();
  const ms = Math.round(endedAt - startedAt);
  const status = await running.status;

  return buildOutcome({ command, hasTimedOut, ms, status, waited });
}
