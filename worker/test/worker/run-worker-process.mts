/** Running the real worker entry point as a child process, as the CLI does. */
import { type ChildProcessByStdio, spawn } from 'node:child_process';
import { once } from 'node:events';
import { performance } from 'node:perf_hooks';
import { env as parentEnv, execPath } from 'node:process';
import { createInterface } from 'node:readline';
import type { Readable, Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { Option } from 'effect';

const ENTRY_URL = new URL('../../worker.mts', import.meta.url);
const SWAP_URL = new URL('swap-handlers.mts', import.meta.url);
const ENTRY = fileURLToPath(ENTRY_URL);
const SWAP = fileURLToPath(SWAP_URL);

/**
 * When the test closes the worker's standard input. `when-ready` closes it once `waitUntilReady` resolves, such as
 * when a probe sees the check's own process running.
 */
export type CloseInput = 'after-first-line' | 'after-request' | 'at-exit' | 'when-ready';

/** Input of `runWorkerProcess`. */
type RunWorkerProcessInput = {
  readonly close: CloseInput;
  /** The entry point to run, `worker.mts` by default, or the bundle. */
  readonly entry?: string;
  /** Variables to set on top of this process's environment. */
  readonly env?: Readonly<Record<string, string>>;
  /** The text written to standard input. A request line ends with a newline. */
  readonly input: string;
  /** Whether to load the fake handlers through the test-only seam. */
  readonly shouldSwap: boolean;
  /** With `when-ready`: resolves when standard input should close. */
  readonly waitUntilReady?: () => Promise<void>;
};

/** What the worker wrote, and how it exited. */
export type WorkerRun = {
  /** The exit code. None when a signal ended the worker. */
  readonly code: Option.Option<number>;
  readonly lines: readonly string[];
  readonly stderr: string;
  /** Milliseconds from closing standard input to the worker's exit, none when it was closed at exit. */
  readonly stopMs: Option.Option<number>;
};

/** A started worker with piped streams. */
type Worker = ChildProcessByStdio<Writable, Readable, Readable>;

/** A worker under test reaches no model unless a test sets these, whatever the machine's own environment holds. */
const NO_MODEL_ENV = { OPENROUTER_API_KEY: '', TENET_RECORD: '', TENET_REPLAY: '' } as const;

/** Input of `startWorker`. */
type StartWorkerInput = { readonly entry: string; readonly env: Readonly<Record<string, string>>; readonly input: string; readonly shouldSwap: boolean };

/** Input of `readLines`. */
type ReadLinesInput = { readonly child: Worker; readonly close: CloseInput };

/** Starts the worker, with the fake handlers when asked, and writes `input` to its standard input. */
function startWorker({ entry, env, input, shouldSwap }: StartWorkerInput): Worker {
  const preload: string[] = [];

  if (shouldSwap) {
    preload.push('--import', SWAP);
  }

  const child = spawn(execPath, [...preload, entry], { env: { ...parentEnv, ...NO_MODEL_ENV, ...env }, stdio: ['pipe', 'pipe', 'pipe'] });

  child.stdin.write(input);

  return child;
}

/** Reads every standard output line, closing standard input after the first line when asked. */
async function readLines({ child, close }: ReadLinesInput): Promise<readonly string[]> {
  const lines: string[] = [];
  const reader = createInterface({ input: child.stdout });

  for await (const line of reader) {
    lines.push(line);

    if (close === 'after-first-line' && lines.length === 1) {
      child.stdin.end();
    }
  }

  return lines;
}

/** Input of `collectStderr`. */
type CollectStderrInput = { readonly child: Worker };

/** Collects standard error as it arrives. */
function collectStderr({ child }: CollectStderrInput): readonly string[] {
  const errors: string[] = [];

  child.stderr.setEncoding('utf-8');
  child.stderr.on('data', (chunk: string) => {
    errors.push(chunk);
  });

  return errors;
}

/** Input of `scheduleClose`. */
type ScheduleCloseInput = { readonly child: Worker; readonly close: CloseInput; readonly waitUntilReady: RunWorkerProcessInput['waitUntilReady'] };

/** Input of `closeWhenReady`. */
type CloseWhenReadyInput = { readonly child: Worker; readonly wait: () => Promise<void> };

/** Closes standard input once `wait` resolves. */
async function closeWhenReady({ child, wait }: CloseWhenReadyInput): Promise<void> {
  await wait();
  child.stdin.end();
}

/** Closes standard input when `close` says, and returns a reader of the milliseconds since it closed, none before then. */
function scheduleClose({ child, close, waitUntilReady }: ScheduleCloseInput): () => Option.Option<number> {
  let closedAt = Option.none<number>();

  child.stdin.on('finish', () => {
    const now = performance.now();

    closedAt = Option.some(now);
  });

  if (close === 'after-request') {
    child.stdin.end();
  }

  if (close === 'when-ready' && waitUntilReady !== undefined) {
    void closeWhenReady({ child, wait: waitUntilReady });
  }

  return () => Option.map(closedAt, (at) => performance.now() - at);
}

/** Runs the worker once, collecting every standard output line and all of standard error. */
export async function runWorkerProcess({ close, entry = ENTRY, env = {}, input, shouldSwap, waitUntilReady }: RunWorkerProcessInput): Promise<WorkerRun> {
  const child = startWorker({ entry, env, input, shouldSwap });
  const exited = once(child, 'exit');
  const errors = collectStderr({ child });
  const readStopMs = scheduleClose({ child, close, waitUntilReady });
  const lines = await readLines({ child, close });

  await exited;
  child.stdin.destroy();

  const stopMs = readStopMs();

  return { code: Option.fromNullOr(child.exitCode), lines, stderr: errors.join(''), stopMs };
}
