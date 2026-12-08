/** Orchestrates one CLI run: parse, open engine operations, execute verb, publish, emit, and exit code. */
import { Effect, Function as Fn, Option, Result } from 'effect';
import {
  EXIT_CANCELLED,
  EXIT_FAILED,
  EXIT_HOLDS,
  exitCode,
  NO_SOURCES,
  type Report,
  type SourceLines,
} from '../report/index.mts';
import { executeVerb } from './dispatch.mts';
import { emitReport, publishPullRequest, writeUsageError } from './emit/index.mts';
import { buildEngineEnvironment, type Environment, readEnvironment } from './environment/index.mts';
import { buildFailure, buildFailureReport } from './failure/index.mts';
import type { OpenEngineInput, OpenOperations } from './operations.mts';
import type { CliStreams } from './output.mts';
import { type Invocation, parseArguments } from './parser/index.mts';
import { formatDate, readGitName } from './today/index.mts';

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

type ExecutionResult = Readonly<{
  isInterrupted: boolean;
  report: Report;
  sources: SourceLines;
}>;

type LinkSignalInput = Readonly<{
  controller: AbortController;
  signal: Option.Option<AbortSignal>;
}>;

type ExecuteSessionInput = Readonly<{
  cwd: string;
  cwdError: Option.Option<string>;
  environment: Environment;
  invocation: Invocation;
  open: OpenOperations;
  person: Option.Option<string>;
  signal: Option.Option<AbortSignal>;
  streams: CliStreams;
  today: string;
}>;

type BuildOpenInput = Readonly<{
  cwd: string;
  environment: Environment;
  invocation: Invocation;
  person: Option.Option<string>;
  streams: CliStreams;
  today: string;
}>;

type WriteHelpInput = Readonly<{ streams: CliStreams; text: string }>;
type ResolvePersonInput = Readonly<{ run: RunCliInput }>;
type ResolveTodayInput = Readonly<{ run: RunCliInput }>;
type RunInvocationInput = Readonly<{ invocation: Invocation; run: RunCliInput }>;
type BuildCwdFailureInput = Readonly<{ error: string; invocation: Invocation }>;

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

function linkCancelSignal({ controller, signal }: LinkSignalInput): () => void {
  if (Option.isNone(signal)) {
    return Fn.constVoid;
  }

  const upstream = signal.value;

  if (upstream.aborted) {
    controller.abort();

    return Fn.constVoid;
  }

  const abortController = new AbortController();

  upstream.addEventListener(
    'abort',
    () => {
      controller.abort();
    },
    { once: true, signal: abortController.signal },
  );

  return () => {
    abortController.abort();
  };
}

function buildOpenInput({ cwd, environment, invocation, person, streams, today }: BuildOpenInput): OpenEngineInput {
  const isAttended = streams.terminals.isStdinTerminal && streams.terminals.isStderrTerminal;
  const engineEnv = buildEngineEnvironment({ environment, isAttended, person, today });
  const base = { environment: engineEnv, isPrivate: invocation.flags.isPrivate, start: cwd };

  if (Option.isSome(invocation.flags.budgetUsd)) {
    return { ...base, budgetUsd: invocation.flags.budgetUsd.value };
  }

  return base;
}

function buildCwdFailureResult({ error, invocation }: BuildCwdFailureInput): ExecutionResult {
  const message = `Tenet cannot read the working directory: ${error}`;

  const failure = buildFailure({
    code: 'working_directory',
    help: 'Run Tenet from a folder that exists.',
    message,
  });

  return {
    isInterrupted: false,
    report: buildFailureReport({ failure, root: '.', verb: invocation.verb }),
    sources: NO_SOURCES,
  };
}

type RunWithOperationsInput = Readonly<{
  environment: Environment;
  invocation: Invocation;
  openInput: OpenEngineInput;
  open: OpenOperations;
  signal: Option.Option<AbortSignal>;
  streams: CliStreams;
}>;

async function runWithOperations({
  environment,
  invocation,
  open,
  openInput,
  signal,
  streams,
}: RunWithOperationsInput): Promise<ExecutionResult> {
  const operations = await open(openInput);
  const controller = new AbortController();
  const detach = linkCancelSignal({ controller, signal });

  try {
    const outcome = await executeVerb({ environment, invocation, operations, signal: controller.signal, streams });
    const sources = await operations.readSources({ report: outcome.report });

    return { isInterrupted: outcome.isInterrupted, report: outcome.report, sources };
  } finally {
    detach();
  }
}

async function executeSession({
  cwd,
  cwdError,
  environment,
  invocation,
  open,
  person,
  signal,
  streams,
  today,
}: ExecuteSessionInput): Promise<ExecutionResult> {
  if (Option.isSome(cwdError)) {
    return buildCwdFailureResult({ error: cwdError.value, invocation });
  }

  const openInput = buildOpenInput({ cwd, environment, invocation, person, streams, today });

  return await runWithOperations({ environment, invocation, open, openInput, signal, streams });
}

async function writeHelpOutput({ streams, text }: WriteHelpInput): Promise<number> {
  const attempt = Effect.try(() => streams.out.write(text));
  const settled = Effect.result(attempt);
  const written = await Effect.runPromise(settled);

  if (Result.isSuccess(written)) {
    return EXIT_HOLDS;
  }

  return EXIT_FAILED;
}

async function resolvePerson({ run }: ResolvePersonInput): Promise<Option.Option<string>> {
  if (run.person !== undefined) {
    return Option.some(run.person);
  }

  return await readGitName({ start: run.cwd });
}

function resolveToday({ run }: ResolveTodayInput): string {
  if (run.today !== undefined) {
    return run.today;
  }

  const now = new Date();

  return formatDate({ now });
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
  const person = await resolvePerson({ run });
  const today = resolveToday({ run });
  const cwdError = Option.fromNullishOr(run.cwdError);
  const signal = Option.fromNullishOr(run.signal);

  const executed = await executeSession({
    cwd: run.cwd,
    cwdError,
    environment,
    invocation,
    open: run.open,
    person,
    signal,
    streams: run.streams,
    today,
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
