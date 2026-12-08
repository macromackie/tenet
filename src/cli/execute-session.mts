/** Opens engine operations for one CLI invocation, links cancellation, runs the verb, and reads report sources. */
import { Function as Fn, Option } from 'effect';
import { NO_SOURCES, type Report, type SourceLines } from '../report/index.mts';
import { executeVerb } from './dispatch.mts';
import { buildEngineEnvironment, type Environment } from './environment/index.mts';
import { buildFailure, buildFailureReport } from './failure/index.mts';
import type { OpenEngineInput, OpenOperations } from './operations.mts';
import type { CliStreams } from './output.mts';
import type { Invocation } from './parser/index.mts';
import { formatDate, readGitName } from './today/index.mts';

/** Output of executing one CLI verb before PR publishing and report formatting. */
export type ExecutionResult = Readonly<{
  isInterrupted: boolean;
  report: Report;
  sources: SourceLines;
}>;

/** Input of `executeSession`. */
type ExecuteSessionInput = Readonly<{
  cwd: string;
  cwdError?: string;
  environment: Environment;
  invocation: Invocation;
  open: OpenOperations;
  person?: string;
  signal?: AbortSignal;
  streams: CliStreams;
  today?: string;
}>;

type LinkSignalInput = Readonly<{
  controller: AbortController;
  signal: Option.Option<AbortSignal>;
}>;

type BuildOpenInput = Readonly<{
  cwd: string;
  environment: Environment;
  invocation: Invocation;
  person: Option.Option<string>;
  streams: CliStreams;
  today: string;
}>;

type BuildCwdFailureInput = Readonly<{ error: string; invocation: Invocation }>;
type ResolvePersonInput = Readonly<{ cwd: string; person?: string }>;
type ResolveTodayInput = Readonly<{ today?: string }>;

type RunWithOperationsInput = Readonly<{
  environment: Environment;
  invocation: Invocation;
  open: OpenOperations;
  openInput: OpenEngineInput;
  signal: Option.Option<AbortSignal>;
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
  const budgetUsd = Option.getOrUndefined(invocation.flags.budgetUsd);
  const timeLimitSeconds = Option.getOrUndefined(invocation.flags.timeLimitSeconds);

  return {
    environment: engineEnv,
    isPrivate: invocation.flags.isPrivate,
    start: cwd,
    ...(budgetUsd !== undefined && { budgetUsd }),
    ...(timeLimitSeconds !== undefined && { timeLimitSeconds }),
  };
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

async function resolvePerson({ cwd, person }: ResolvePersonInput): Promise<Option.Option<string>> {
  if (person !== undefined) {
    return Option.some(person);
  }

  return await readGitName({ start: cwd });
}

function resolveToday({ today }: ResolveTodayInput): string {
  if (today !== undefined) {
    return today;
  }

  const now = new Date();

  return formatDate({ now });
}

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

/** Resolves identity/date, opens engine operations, executes the parsed verb, and returns the report and sources. */
export async function executeSession({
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
  if (cwdError !== undefined) {
    return buildCwdFailureResult({ error: cwdError, invocation });
  }

  const resolvedPerson = await resolvePerson({ cwd, ...(person !== undefined && { person }) });
  const resolvedToday = resolveToday({ ...(today !== undefined && { today }) });
  const openInput = buildOpenInput({ cwd, environment, invocation, person: resolvedPerson, streams, today: resolvedToday });
  const upstreamSignal = Option.fromNullishOr(signal);

  return await runWithOperations({ environment, invocation, open, openInput, signal: upstreamSignal, streams });
}
