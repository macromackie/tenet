/** Deterministic offline state-machine interleaving tests for `WarmPoolState` container leak prevention. */

import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { Data, Deferred, Effect, Option } from 'effect';
import { createViewTracker } from 'tenet/cases';
import { createWarmContainerPool, type SandboxSettings } from 'tenet/sandbox';
import { createFakeHost, type FakeContainerHost, type WarmSlot } from './fake-warm-host.mts';

type AcquireInput = Parameters<ReturnType<typeof createWarmContainerPool>['acquire']>[0];
type Gate = Readonly<{ release: () => void; wait: () => Promise<void> }>;
type GatedHook = Readonly<{ entered: Gate; gate: Gate; runHook: () => Promise<void> }>;

const SEED_COUNT = 12;
const STEPS_PER_SEED = 16;
const CLOSE_STEP = 12;
const ACTION_MOD = 4;
const FAIL_RESET_MOD = 5;
const REUSE_MOD = 2;
const LCG_MULT = 1_664_525;
const LCG_INC = 1_013_904_223;
const LCG_MOD = 2_147_483_648;
const TRACE_CONCURRENCY = 16;
const TEST_LIMITS = { memoryBytes: 1_048_576, outputBytes: 65_536, wallMs: 5_000 } as const;
const TEST_SETTINGS: SandboxSettings = { backend: 'container', docker: {}, home: '/home/test', image: Option.some('test-image:latest'), path: '/usr/bin' };

class SimulatedResetError extends Data.TaggedError('SimulatedResetError')<{ readonly message: string }> {}

function createGate(): Gate {
  const deferred = Deferred.makeUnsafe<boolean>();

  function release(): void {
    const done = Effect.succeed(true);

    Deferred.doneUnsafe(deferred, done);
  }

  async function wait(): Promise<void> {
    const waiting = Deferred.await(deferred);

    await Effect.runPromise(waiting);
  }

  return { release, wait };
}

function createGatedHook(): GatedHook {
  const entered = createGate();
  const gate = createGate();

  async function runHook(): Promise<void> {
    entered.release();
    await gate.wait();
  }

  return { entered, gate, runHook };
}

function buildAcquireInput(): AcquireInput {
  return { limits: TEST_LIMITS, pinnedDeps: { dirs: [], hasNodeCache: false }, projectRoot: '/project', settings: TEST_SETTINGS, tracker: createViewTracker() };
}

function openTestPool(host: FakeContainerHost): ReturnType<typeof createWarmContainerPool> {
  const controller = new AbortController();

  return createWarmContainerPool({ ports: host.ports, signal: controller.signal });
}

async function trackClose(pool: ReturnType<typeof createWarmContainerPool>): Promise<Readonly<{ isResolved: () => boolean; promise: Promise<void> }>> {
  let done = false;

  async function runClose(): Promise<void> {
    await pool.close();

    done = true;
  }

  function isResolved(): boolean {
    return done;
  }

  const promise = runClose();

  await Promise.resolve();

  return { isResolved, promise };
}

type AcquireWhileBlockedInput = Readonly<{ gate: Gate; pool: ReturnType<typeof createWarmContainerPool> }>;

async function acquireAndCloseWhileBlocked({ gate, pool }: AcquireWhileBlockedInput): Promise<Option.Option<WarmSlot>> {
  const acquireInput = buildAcquireInput();
  const acquiring = pool.acquire(acquireInput);
  const closing = pool.close();

  gate.release();

  const acquired = await acquiring;

  await closing;

  return acquired;
}

/** `close()` while `readUser` is suspended prevents `acquire()` from ever booting a container. */
async function checkCloseDuringReadUserNeverBootsContainer(): Promise<void> {
  const readGate = createGate();
  const host = createFakeHost({ onReadUser: readGate.wait });
  const pool = openTestPool(host);
  const acquired = await acquireAndCloseWhileBlocked({ gate: readGate, pool });
  const isNone = Option.isNone(acquired);
  const started = host.readStartedCount();

  assert.deepEqual([isNone, started, host.liveContainers.size], [true, 0, 0]);
}

type CloseWhileSuspendedInput = Readonly<{ hook: GatedHook; pool: ReturnType<typeof createWarmContainerPool> }>;

async function closeWhileSuspended({ hook, pool }: CloseWhileSuspendedInput): Promise<void> {
  await hook.entered.wait();

  const closing = await trackClose(pool);
  const resolvedEarly = closing.isResolved();

  assert.equal(resolvedEarly, false);

  hook.gate.release();
  await closing.promise;
}

/** `close()` waits for an in-flight `startSlot` and removes the container before resolving. */
async function checkCloseWaitsForInFlightStart(): Promise<void> {
  const start = createGatedHook();
  const host = createFakeHost({ onStartSlot: start.runHook });
  const pool = openTestPool(host);
  const acquireInput = buildAcquireInput();
  const acquiring = pool.acquire(acquireInput);

  await closeWhileSuspended({ hook: start, pool });

  const acquired = await acquiring;
  const isNone = Option.isNone(acquired);

  assert.deepEqual([isNone, host.liveContainers.size], [true, 0]);
}

/** `close()` waits for an in-flight `resetSlot` and removes the slot before resolving. */
async function checkCloseWaitsForInFlightReset(): Promise<void> {
  const reset = createGatedHook();
  const host = createFakeHost({ onResetSlot: reset.runHook });
  const pool = openTestPool(host);
  const acquireInput = buildAcquireInput();
  const acquired = await pool.acquire(acquireInput);
  const slot = Option.getOrThrow(acquired);
  const releasing = pool.release({ isReusable: true, slot });

  await closeWhileSuspended({ hook: reset, pool });
  await releasing;
  assert.equal(host.liveContainers.size, 0);
}

function createSeededRng(seed: number): () => number {
  let state = seed;

  return () => {
    state = (state * LCG_MULT + LCG_INC) % LCG_MOD;

    return state;
  };
}

function listStepIndices(count: number): readonly number[] {
  const indices: number[] = [];

  for (let index = 0; index < count; index += 1) {
    indices.push(index);
  }

  return indices;
}

type BuildTraceRunnerInput = Readonly<{
  pool: ReturnType<typeof createWarmContainerPool>;
  readRand: () => number;
}>;

function createTraceRunner({ pool, readRand }: BuildTraceRunnerInput): (step: number) => Promise<void> {
  const held: WarmSlot[] = [];

  async function acquireOne(): Promise<void> {
    const acquireInput = buildAcquireInput();
    const acquired = await pool.acquire(acquireInput);

    if (Option.isSome(acquired)) {
      held.push(acquired.value);
    }
  }

  async function releaseOne(): Promise<void> {
    const slot = held.pop();

    if (slot !== undefined) {
      const isReusable = readRand() % REUSE_MOD === 0;

      await pool.release({ isReusable, slot });
    }
  }

  return async function runStep(step: number): Promise<void> {
    const action = readRand() % ACTION_MOD;

    if (action <= 1) {
      await acquireOne();
    } else if (action === REUSE_MOD && held.length > 0) {
      await releaseOne();
    } else if (step === CLOSE_STEP) {
      await pool.close();
    }
  };
}

async function yieldStart(): Promise<void> {
  await Promise.resolve();
}

function createSeededHost(readRand: () => number): FakeContainerHost {
  async function onResetSlot(): Promise<void> {
    await Promise.resolve();

    if (readRand() % FAIL_RESET_MOD === 0) {
      throw new SimulatedResetError({ message: 'simulated reset failure' });
    }
  }

  return createFakeHost({ onResetSlot, onStartSlot: yieldStart });
}

async function runSeededTrace(seed: number): Promise<void> {
  const readRand = createSeededRng(seed);
  const host = createSeededHost(readRand);
  const pool = openTestPool(host);
  const runStep = createTraceRunner({ pool, readRand });
  const steps = listStepIndices(STEPS_PER_SEED);

  const running = Effect.forEach(
    steps,
    (step) => {
      const stepEffect = Effect.promise(async () => await runStep(step));

      return Effect.result(stepEffect);
    },
    { concurrency: TRACE_CONCURRENCY, discard: true },
  );

  await Effect.runPromise(running);
  await pool.close();

  const seedText = JSON.stringify(seed);

  assert.equal(host.liveContainers.size, 0, `seed ${seedText} leaked containers`);
}

/** Seeded concurrent interleaving traces across acquire/release/reset/close leave zero leaked containers. */
async function checkSeededInterleavingsNeverLeak(): Promise<void> {
  for (let seed = 1; seed <= SEED_COUNT; seed += 1) {
    // oxlint-disable-next-line no-await-in-loop -- Runs deterministic seeded traces one by one.
    await runSeededTrace(seed);
  }
}

void describe('WarmPoolState deterministic concurrency state machine', () => {
  void it('never boots a container when closed while readUser is in flight', async () => await checkCloseDuringReadUserNeverBootsContainer());
  void it('waits for in-flight startSlot and removes the container on close', async () => await checkCloseWaitsForInFlightStart());
  void it('waits for in-flight resetSlot and removes the container on close', async () => await checkCloseWaitsForInFlightReset());
  void it('leaks zero containers across deterministic seeded acquire/release/reset/close interleavings', async () => await checkSeededInterleavingsNeverLeak());
});
