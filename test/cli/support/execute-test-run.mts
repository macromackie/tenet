/** Runs `runCli` against a test double with captured stdout/stderr streams. */
import { runCli, type RunCliInput, type Terminals } from 'tenet/cli';
import { createCaptureStreams, type CreateCaptureStreamsInput } from './create-capture-streams.mts';
import type { DoubleHandle } from './create-double.mts';

/** Input of `executeTestRun`. */
type ExecuteTestRunInput = Readonly<{
  args: readonly string[];
  cwdError?: string;
  double: DoubleHandle;
  env?: NodeJS.ProcessEnv;
  isAllTerminals?: boolean;
  keys?: string;
  signal?: AbortSignal;
  terminals?: Terminals;
}>;

/** Captured exit code, stdout, and stderr from one test CLI run. */
type TestRunResult = Readonly<{
  code: number;
  error: string;
  out: string;
}>;

type BuildRunInput = Readonly<{
  input: ExecuteTestRunInput;
  streams: RunCliInput['streams'];
}>;

function buildCaptureInput(input: ExecuteTestRunInput): CreateCaptureStreamsInput {
  if (input.terminals !== undefined) {
    return { terminals: input.terminals };
  }

  if (input.isAllTerminals !== undefined && input.keys !== undefined) {
    return { isAllTerminals: input.isAllTerminals, keys: input.keys };
  }

  if (input.isAllTerminals !== undefined) {
    return { isAllTerminals: input.isAllTerminals };
  }

  if (input.keys !== undefined) {
    return { keys: input.keys };
  }

  return {};
}

function buildCliInput({ input, streams }: BuildRunInput): RunCliInput {
  const base: RunCliInput = {
    args: input.args,
    cwd: '/nowhere/my-app',
    env: input.env ?? {},
    open: input.double.open,
    person: '@macromackie',
    streams,
    today: '2026-11-30',
  };

  if (input.cwdError !== undefined && input.signal !== undefined) {
    return { ...base, cwdError: input.cwdError, signal: input.signal };
  }

  if (input.cwdError !== undefined) {
    return { ...base, cwdError: input.cwdError };
  }

  if (input.signal !== undefined) {
    return { ...base, signal: input.signal };
  }

  return base;
}

/** Runs `runCli` with captured streams against `input.double` and returns exit code, stdout, and stderr. */
export async function executeTestRun(input: ExecuteTestRunInput): Promise<TestRunResult> {
  const captureInput = buildCaptureInput(input);
  const captured = createCaptureStreams(captureInput);
  const cliInput = buildCliInput({ input, streams: captured.streams });
  const code = await runCli(cliInput);

  return { code, error: captured.readError(), out: captured.readOut() };
}
