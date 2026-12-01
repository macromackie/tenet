/**
 * Every wait the parallel exam added lets go of its slot: a job cancelled while it waits for a slot, while its model
 * request is in flight or while a tool runs ends `cancelled`, a close stops a running job before its store closes, and
 * a task that throws frees its slot for the next.
 */
import { strict as assert } from 'node:assert';
import { performance } from 'node:perf_hooks';
import { describe, it } from 'node:test';
import { Deferred, Effect } from 'effect';
import { createLimiter, type Limiter } from '../../agent/index.mts';
import type { AgentOutcome, Tool } from '../../protocol/index.mts';
import { buildJob, type FakeProvider, type FakeTurn, type LimitedRuntime, openLimitedRuntime, runInSlot, TestError, waitUntil } from './support/index.mts';

/** The text that makes the fake hold a request open. */
const HOLD = 'hold this request';

/** The message of a job the fake answers. */
const ANSWERED = 'Check the change.';

/** The fake's one answer: submit `holds`. */
const SUBMIT_HOLDS = [{ call: { arguments: { state: 'holds' }, tool: 'submit' } }] as const satisfies readonly FakeTurn[];

/** The most a cancelled job may take to end, in milliseconds: far below the 60 second stream timeout. */
const CANCEL_MS = 5_000;

/** A close that has not ended by then hangs, and fails the test. */
const CLOSE_LIMIT_MS = 20_000;

/** A runtime on the fake, with one slot. */
type Opened = LimitedRuntime;

/** Input of `openRuntime`. `turns` is what the fake answers. */
type OpenRuntimeInput = { readonly turns: readonly FakeTurn[] };

/** Starts the fake and a runtime on it, and a limiter of one slot, as a contract's lane or a full limiter has. */
async function openRuntime({ turns }: OpenRuntimeInput): Promise<Opened> {
  return await openLimitedRuntime({ holdOn: HOLD, maxJobs: 1, turns });
}

/** Input of `waitForHeld`. */
type WaitForHeldInput = { readonly fake: FakeProvider };

/** Waits until the fake holds one request open. */
async function waitForHeld({ fake }: WaitForHeldInput): Promise<void> {
  function isHeld(): boolean {
    return fake.readHeld() === 1;
  }

  await waitUntil({ isDone: isHeld });
}

/** Input of `runKindInSlot`. `message` is the job's message, and `tools` its tools. */
type RunKindInSlotInput = Opened & { readonly message: string; readonly signal: AbortSignal; readonly tools?: readonly Tool[] };

/** The kind of an outcome: `submitted`, or the kind of its failure. */
function readKind(outcome: AgentOutcome): string {
  if ('failed' in outcome) {
    return outcome.failed.kind;
  }

  return 'submitted';
}

/** Runs one job in the limiter's slot, cancellable by `signal`, as the gate runs a keeper's reading. Returns its kind. */
async function runKindInSlot({ limiter, message, runtime, signal, tools = [] }: RunKindInSlotInput): Promise<string> {
  const job = buildJob({ message, tools });
  const outcome = await runInSlot({ job, limiter, runtime, signal });

  return readKind(outcome);
}

/** What a scenario saw: the cancelled job's kind, the next job's kind, and the model requests made. */
type Seen = { readonly cancelled: string; readonly next: string; readonly requests: number };

/** Input of `finishScenario`. `cancelled` is the cancelled job's kind. */
type FinishScenarioInput = Opened & { readonly cancelled: string };

/** Runs one more job in the slot, which proves the slot was let go, then closes the runtime and the fake. */
async function finishScenario(input: FinishScenarioInput): Promise<Seen> {
  const signal = AbortSignal.any([]);
  const requests = input.runtime.readRequests();
  const next = await runKindInSlot({ ...input, message: ANSWERED, signal });

  await input.runtime.close();
  await input.fake.close();

  return { cancelled: input.cancelled, next, requests };
}

/** Clause keepers/many-keepers-run-at-once-bounded-by-one-concurrency-limit (cancel while the request is in flight). */
async function checkCancelWhileRunning(): Promise<void> {
  const opened = await openRuntime({ turns: SUBMIT_HOLDS });
  const controller = new AbortController();
  const running = runKindInSlot({ ...opened, message: HOLD, signal: controller.signal });

  await waitForHeld(opened);

  const started = performance.now();

  controller.abort();

  const cancelled = await running;
  const isPrompt = performance.now() - started < CANCEL_MS;
  const seen = await finishScenario({ ...opened, cancelled });

  assert.deepEqual({ ...seen, isPrompt }, { cancelled: 'cancelled', isPrompt: true, next: 'submitted', requests: 1 });
}

/**
 * Clause keepers/many-keepers-run-at-once-bounded-by-one-concurrency-limit (the runtime closes while a request is in
 * flight): the close waits until the aborted job's conversation is idle, so the abort never runs on a closed store and
 * the job ends `cancelled`.
 */
async function checkCloseWhileRunning(): Promise<void> {
  const opened = await openRuntime({ turns: SUBMIT_HOLDS });
  const signal = AbortSignal.any([]);
  const running = runKindInSlot({ ...opened, message: HOLD, signal });

  await waitForHeld(opened);
  await opened.runtime.close();

  const ended = await running;

  await opened.fake.close();

  assert.equal(ended, 'cancelled');
}

/** A slot held until the test lets it go. */
type HeldSlot = { readonly holding: Promise<true>; readonly release: () => void };

/** Input of `holdSlot`. */
type HoldSlotInput = { readonly limiter: Limiter };

/** Takes the limiter's slot and keeps it until `release`. */
function holdSlot({ limiter }: HoldSlotInput): HeldSlot {
  const holder = Deferred.makeUnsafe<true>();

  async function runTask(): Promise<true> {
    const waiting = Deferred.await(holder);

    return await Effect.runPromise(waiting);
  }

  function release(): void {
    const done = Effect.succeed(true as const);

    Deferred.doneUnsafe(holder, done);
  }

  return { holding: limiter.run({ runTask }), release };
}

/** Clause keepers/many-keepers-run-at-once-bounded-by-one-concurrency-limit (cancel while waiting for a slot). */
async function checkCancelWhileQueued(): Promise<void> {
  const opened = await openRuntime({ turns: SUBMIT_HOLDS });
  const held = holdSlot(opened);
  const controller = new AbortController();
  const queued = runKindInSlot({ ...opened, message: ANSWERED, signal: controller.signal });

  controller.abort();
  held.release();
  await held.holding;

  const cancelled = await queued;
  const seen = await finishScenario({ ...opened, cancelled });

  assert.deepEqual(seen, { cancelled: 'cancelled', next: 'submitted', requests: 0 });
}

/** The parameters of a tool that takes nothing. */
const NO_PARAMETERS = { additionalProperties: false, properties: {}, type: 'object' } as const satisfies Tool['parameters'];

/** A tool that does not end until the test lets it, such as a script that runs until its timeout. */
type StuckTool = { readonly isCalled: () => boolean; readonly release: () => void; readonly tool: Tool };

/** Builds a tool whose call waits until the test releases it. */
function buildStuckTool(): StuckTool {
  const released = Deferred.makeUnsafe<string>();
  const calls: string[] = [];

  async function execute(): Promise<string> {
    const waiting = Deferred.await(released);

    calls.push('wait');

    return await Effect.runPromise(waiting);
  }

  function release(): void {
    const done = Effect.succeed('done');

    Deferred.doneUnsafe(released, done);
  }

  function isCalled(): boolean {
    return calls.length > 0;
  }

  return { isCalled, release, tool: { description: 'Wait.', execute, name: 'wait', parameters: NO_PARAMETERS } };
}

/** The fake first calls the stuck tool, then submits. */
const CALL_THEN_SUBMIT = [{ call: { arguments: {}, tool: 'wait' } }, ...SUBMIT_HOLDS] as const satisfies readonly FakeTurn[];

/** Clause keepers/many-keepers-run-at-once-bounded-by-one-concurrency-limit (cancel while a tool runs). */
async function checkCancelWhileToolRuns(): Promise<void> {
  const opened = await openRuntime({ turns: CALL_THEN_SUBMIT });
  const stuck = buildStuckTool();
  const controller = new AbortController();
  const running = runKindInSlot({ ...opened, message: ANSWERED, signal: controller.signal, tools: [stuck.tool] });

  await waitUntil({ isDone: stuck.isCalled });
  controller.abort();

  const cancelled = await running;

  stuck.release();

  const seen = await finishScenario({ ...opened, cancelled });

  assert.deepEqual(seen, { cancelled: 'cancelled', next: 'submitted', requests: 1 });
}

/** A task that fails. */
async function failInLane(): Promise<never> {
  const failure = new TestError({ message: 'the check runner threw' });

  return await Promise.reject(failure);
}

/** A task that succeeds. */
async function runInLane(): Promise<string> {
  return await Promise.resolve('ran');
}

/** Clause sandbox (the checks of one contract never run at the same time): a throw frees the lane. */
async function checkThrowFreesLane(): Promise<void> {
  const lane = createLimiter({ maxJobs: 1 });
  const first = lane.run({ runTask: failInLane });
  const second = lane.run({ runTask: runInLane });

  await assert.rejects(first, /the check runner threw/v);

  const ran = await second;
  const after = await lane.run({ runTask: runInLane });

  assert.deepEqual([ran, after], ['ran', 'ran']);
}

void describe('waits of the parallel exam', () => {
  void it('ends a job cancelled while its request is in flight, and frees its slot', async () => await checkCancelWhileRunning());
  void it('ends a job cancelled while it waits for a slot without a request, and frees the slot', async () => await checkCancelWhileQueued());
  void it('ends a job cancelled while a tool runs, and frees its slot', async () => await checkCancelWhileToolRuns());
  void it('closes while a request is in flight only after the aborted job has stopped', { timeout: CLOSE_LIMIT_MS }, async () => await checkCloseWhileRunning());
  void it('frees a lane whose task throws, for the task after it', async () => await checkThrowFreesLane());
});
