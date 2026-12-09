/**
 * The one place that builds the real ports of a job from its request: the real sandbox, cases, runner and gate, and,
 * when a key or a replay folder is set, the real agent runtime, keepers and examiner.
 */
import { Option } from 'effect';
import { createLimiter } from '../../agent/index.mts';
import type { Emit, Isolated, Request, RunIsolated } from '../../protocol/index.mts';
import { createRunIsolated, createWarmContainerPool, type ViewKind } from '../../sandbox/index.mts';
import { runTraced, type TraceAttributes } from '../trace/index.mts';
import { composePorts } from './compose-ports.mts';
import { openEventRoute } from './open-event-route.mts';
import { openMeter } from './open-meter.mts';
import { openModels } from './open-models.mts';
import type { Ports, Spend } from './types.mts';

/** At most this many sandboxed commands run simultaneously across keepers, gate checks, and suites in one job. */
const MAX_JOB_SANDBOX_RUNS = 16;

/** The ports of a job, and what closes them and reads what the job spent. */
export type OpenedPorts = {
  readonly close: () => Promise<void>;
  readonly ports: Ports;
  readonly readSpend: () => Spend;
};

/** Input of `openPorts`. `view` is the kind of view the preflight found this machine allows; left out, the sandbox decides. */
type OpenSandboxInput = {
  readonly emit: Emit;
  readonly flushEvents?: () => Promise<void>;
  readonly request: Request;
  readonly signal: AbortSignal;
  readonly view?: ViewKind;
};

/** The sandbox of a job, and what stops every command still running in it and destroys any warm containers. */
type OpenedSandbox = { readonly close: () => Promise<void>; readonly runIsolated: RunIsolated };

/** What a job without models spent. */
const NOTHING_SPENT = { costUsd: 0, requests: 0 } as const satisfies Spend;

/** Input of `readBase`. */
type ReadBaseInput = { readonly request: Request };

/** The commit a `check` job's diff starts from. Other jobs give a keeper no diff. */
function readBase({ request }: ReadBaseInput): Option.Option<string> {
  if (request.job === 'check') {
    return Option.fromNullOr(request.payload.base);
  }

  return Option.none();
}

/** What a job without models spent: nothing. */
function readNothingSpent(): Spend {
  return NOTHING_SPENT;
}

/** Closes nothing, for a job without models. */
async function closeNothing(): Promise<void> {
  await Promise.resolve();
}

function buildSandboxSpanAttributes(isolated: Isolated): TraceAttributes {
  return {
    ended: isolated.ended,
    exec_ms: isolated.ms,
    ...(isolated.exit !== null && { exit: isolated.exit }),
  };
}

/**
 * Opens the sandbox of a job. Its commands are stopped at once when the job is cancelled, and when the job ends with
 * commands still running, such as after a failure, so no command and no view outlives the job.
 */
function openSandbox({ request, signal, view }: OpenSandboxInput): OpenedSandbox {
  const closing = new AbortController();
  const stopped = AbortSignal.any([signal, closing.signal]);
  const pool = createWarmContainerPool({ signal: stopped });
  const rawRunIsolated = createRunIsolated({ pool, signal: stopped, stateDirectory: request.state_dir, ...(view !== undefined && { view }) });
  const limiter = createLimiter({ maxJobs: MAX_JOB_SANDBOX_RUNS });

  const runIsolated: RunIsolated = async (runInput) => {
    const queuedAt = performance.now();

    async function runTask(): ReturnType<RunIsolated> {
      const elapsedMs = performance.now() - queuedAt;
      const roundedWaitMs = Math.round(elapsedMs);
      const queueWaitMs = Math.max(0, roundedWaitMs);

      async function runCommand(): ReturnType<RunIsolated> {
        return await rawRunIsolated(runInput);
      }

      return await runTraced({
        attributes: { command: runInput.argv[0] ?? '', queue_wait_ms: queueWaitMs },
        name: 'sandbox',
        readAttributes: buildSandboxSpanAttributes,
        run: runCommand,
      });
    }

    return await limiter.run({ runTask });
  };

  async function close(): Promise<void> {
    closing.abort();
    await pool.close();
  }

  return { close, runIsolated };
}

/** Opens the ports of a job. Models are present only when a key or a replay folder is set. Closing stops the sandbox. */
export async function openPorts(input: OpenSandboxInput): Promise<OpenedPorts> {
  const sandbox = openSandbox(input);
  const { meter, wrapAgent } = openMeter();
  const route = openEventRoute({ emit: input.emit });
  const opened = openModels({ emit: route.emit, request: input.request, runIsolated: sandbox.runIsolated, wrapAgent });
  const models = Option.map(opened, (found) => found.models);
  const base = readBase(input);
  const ports = composePorts({ ...input, base, capture: route.capture, meter, models, runIsolated: sandbox.runIsolated });
  const closing = Option.getOrElse(opened, () => ({ close: closeNothing, readSpend: readNothingSpent }));

  async function close(): Promise<void> {
    await sandbox.close();
    await closing.close();
  }

  return { close, ports, readSpend: closing.readSpend };
}
