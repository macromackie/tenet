/** Standalone Tenet CLI entrypoint compiled into the single-binary executable by Bun. */
import { Console } from 'node:console';
import { Effect, Result } from 'effect';
import { openProcessStreams, type ProcessStreams, renderPanicMessage, runCli, type RunCliInput } from './cli/index.mts';
import { openEngine } from './engine/index.mts';
import { EXIT_FAILED } from './report/index.mts';

const ARGV_START = 2;

type CwdReading = Readonly<{ cwd: string; cwdError?: string }>;
type FormatErrorInput = Readonly<{ error: unknown }>;
type BuildRunInput = Readonly<{ signal: AbortSignal; streams: ProcessStreams; working: CwdReading }>;
type HandleErrorInput = Readonly<{ error: unknown; streams: ProcessStreams }>;
type ExecuteCliInput = Readonly<{ signal: AbortSignal; streams: ProcessStreams }>;

function formatError({ error }: FormatErrorInput): string {
  if (error instanceof Error) {
    return error.message;
  }

  if (typeof error === 'string') {
    return error;
  }

  return 'unexpected failure';
}

async function readWorkingDirectory(): Promise<CwdReading> {
  const attempt = Effect.try(() => process.cwd());
  const settled = Effect.result(attempt);
  const outcome = await Effect.runPromise(settled);

  if (Result.isSuccess(outcome)) {
    return { cwd: outcome.success };
  }

  const { failure } = outcome;
  const cwdError = formatError({ error: failure });

  return { cwd: '.', cwdError };
}

function attachSignalHandlers(controller: AbortController): () => void {
  function onSignal(): void {
    controller.abort();
  }

  // ast-grep-ignore: function-reference-arguments-typescript -- Node process signal listeners are removed by reference and take no AbortSignal.
  process.on('SIGINT', onSignal);
  // ast-grep-ignore: function-reference-arguments-typescript -- Node process signal listeners are removed by reference and take no AbortSignal.
  process.on('SIGTERM', onSignal);

  return () => {
    // ast-grep-ignore: function-reference-arguments-typescript -- Node process signal listeners are removed by reference and take no AbortSignal.
    process.off('SIGINT', onSignal);
    // ast-grep-ignore: function-reference-arguments-typescript -- Node process signal listeners are removed by reference and take no AbortSignal.
    process.off('SIGTERM', onSignal);
  };
}

function buildRunInput({ signal, streams, working }: BuildRunInput): RunCliInput {
  const args = process.argv.slice(ARGV_START);
  const { env } = process;
  const base = { args, cwd: working.cwd, env, open: openEngine, signal, streams };

  if (working.cwdError !== undefined) {
    return { ...base, cwdError: working.cwdError };
  }

  return base;
}

function handleFailure({ error, streams }: HandleErrorInput): never {
  const what = formatError({ error });
  const message = renderPanicMessage({ place: 'tenet', what });

  streams.error.write(message);

  return streams.exit({ code: EXIT_FAILED });
}

async function executeCli({ signal, streams }: ExecuteCliInput): Promise<number> {
  const working = await readWorkingDirectory();
  const input = buildRunInput({ signal, streams, working });

  return await runCli(input);
}

async function runSettledCli({ signal, streams }: ExecuteCliInput): Promise<Result.Result<number, unknown>> {
  const attempt = Effect.tryPromise(async () => await executeCli({ signal, streams }));
  const settled = Effect.result(attempt);

  return await Effect.runPromise(settled);
}

async function runMain(): Promise<void> {
  // oxlint-disable-next-line no-restricted-properties -- Standard output carries only the report, so library console output goes to standard error.
  globalThis.console = new Console({ stderr: process.stderr, stdout: process.stderr });

  const streams = openProcessStreams();
  const controller = new AbortController();
  const detach = attachSignalHandlers(controller);
  const outcome = await runSettledCli({ signal: controller.signal, streams });

  detach();

  if (Result.isFailure(outcome)) {
    handleFailure({ error: outcome.failure, streams });
  }

  streams.exit({ code: outcome.success });
}

// oxlint-disable-next-line node/no-top-level-await -- The CLI owns this process; nothing imports this module.
await runMain();
