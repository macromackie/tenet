/** Orchestrates one CLI run: parse, execute session, publish, emit, and exit code. */
import { Effect, Result } from 'effect';
import { EXIT_CANCELLED, EXIT_FAILED, EXIT_HOLDS, exitCode, type Report } from '../report/index.mts';
import { emitReport, publishPullRequest, writeUsageError } from './emit/index.mts';
import { type Environment, readEnvironment } from './environment/index.mts';
import { executeSession, type ExecutionResult } from './execute-session.mts';
import type { OpenOperations } from './operations.mts';
import type { CliStreams } from './output.mts';
import { type Invocation, parseArguments } from './parser/index.mts';

/** Input of `runCli`. */
export type RunCliInput = Readonly<{
  args: readonly string[];
  cwd: string;
  cwdError?: string;
  env: NodeJS.ProcessEnv;
  open: OpenOperations;
  person?: string;
  signal?: AbortSignal;
  streams: CliStreams;
  today?: string;
}>;

type WriteHelpInput = Readonly<{ streams: CliStreams; text: string }>;
type RunInvocationInput = Readonly<{ invocation: Invocation; run: RunCliInput }>;

type PublishIfCheckInput = Readonly<{
  environment: Environment;
  executed: ExecutionResult;
  invocation: Invocation;
}>;

type PublishAndEmitInput = Readonly<{
  environment: Environment;
  executed: ExecutionResult;
  invocation: Invocation;
  streams: CliStreams;
}>;

async function writeHelpOutput({ streams, text }: WriteHelpInput): Promise<number> {
  const attempt = Effect.try(() => streams.out.write(text));
  const settled = Effect.result(attempt);
  const written = await Effect.runPromise(settled);

  if (Result.isSuccess(written)) {
    return EXIT_HOLDS;
  }

  return EXIT_FAILED;
}

async function publishIfCheck({ environment, executed, invocation }: PublishIfCheckInput): Promise<Report> {
  if (invocation.verb === 'check') {
    return await publishPullRequest({
      github: environment.github,
      report: executed.report,
      sources: executed.sources,
    });
  }

  return executed.report;
}

async function publishAndEmit({ environment, executed, invocation, streams }: PublishAndEmitInput): Promise<number> {
  const published = await publishIfCheck({ environment, executed, invocation });

  const emitted = await emitReport({
    environment,
    report: published,
    sources: executed.sources,
    streams,
    useJson: invocation.flags.useJson,
  });

  if (emitted === 'failed') {
    return EXIT_FAILED;
  }

  if (executed.isInterrupted) {
    return EXIT_CANCELLED;
  }

  return exitCode({ report: published });
}

async function runInvocation({ invocation, run }: RunInvocationInput): Promise<number> {
  const environment = readEnvironment({ env: run.env });

  const executed = await executeSession({
    cwd: run.cwd,
    environment,
    invocation,
    open: run.open,
    streams: run.streams,
    ...(run.cwdError !== undefined && { cwdError: run.cwdError }),
    ...(run.person !== undefined && { person: run.person }),
    ...(run.signal !== undefined && { signal: run.signal }),
    ...(run.today !== undefined && { today: run.today }),
  });

  return await publishAndEmit({ environment, executed, invocation, streams: run.streams });
}

/** Runs one Tenet CLI invocation and returns the process exit code (`0`, `1`, `2`, `3`, or `130`). */
export async function runCli(input: RunCliInput): Promise<number> {
  const parsed = parseArguments({ args: input.args });

  if (parsed.kind === 'help') {
    return await writeHelpOutput({ streams: input.streams, text: parsed.text });
  }

  if (parsed.kind === 'usage') {
    return await writeUsageError({
      cwd: input.cwd,
      hasCwdError: input.cwdError !== undefined,
      message: parsed.message,
      streams: input.streams,
      useJson: parsed.useJson,
    });
  }

  return await runInvocation({ invocation: parsed.invocation, run: input });
}
