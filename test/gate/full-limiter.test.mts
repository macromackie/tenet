/**
 * A failing confirmation repeat cancels the sibling repeat while it holds every slot of the limiter, through the real
 * agent runtime: the exam ends, the cancelled repeat ends `cancelled`, and every slot is free again.
 */
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { Deferred, Effect } from 'effect';
import type { Limiter } from 'tenet/agent';
import type { ReadInput } from 'tenet/gate';
import type { AgentOutcome, Decision, State } from 'tenet/protocol';
import { buildJob, type LimitedRuntime, openLimitedRuntime, runInSlot, waitUntil } from '../agent/index.mts';
import { readCaseName, readExam, runExamScenario } from './support/index.mts';

/** The marker in the held sibling repeat's prompt so the fake holds it open until cancelled. */
const HELD_MARKER = 'hold-sibling-repeat';

/** The case whose confirmation repeats fail on repeat 2 while repeat 3 holds the limiter. */
const FAILED_CASE = 'ceil-instead-of-floor';

/** The slots of the limiter: one for the held sibling repeat, so it fills the limiter. */
const SLOTS = 1;

/** Every reading the fake answers says the clause holds, which is wrong on the failed case. */
const SUBMIT_HOLDS = [{ call: { arguments: { state: 'holds' }, tool: 'submit' } }] as const;

type ReadStateInput = Readonly<{ isPassingRoundOne: boolean; outcome: AgentOutcome }>;

/** The state a submitted reading gives, or `unverified` for one that failed. */
function readState({ isPassingRoundOne, outcome }: ReadStateInput): State {
  if ('failed' in outcome) {
    return 'unverified';
  }

  if (isPassingRoundOne) {
    return 'violated';
  }

  return 'holds';
}

type BuildPromptInput = Readonly<{ isHeldRepeat: boolean; name: string }>;

function buildPrompt({ isHeldRepeat, name }: BuildPromptInput): string {
  if (isHeldRepeat) {
    return `Read ${name} ${HELD_MARKER}.`;
  }

  return `Read the case ${name}.`;
}

function buildCaseJob({ isHeldRepeat, name }: BuildPromptInput): ReturnType<typeof buildJob> {
  const message = buildPrompt({ isHeldRepeat, name });

  return buildJob({ message });
}

/** The reading on the real runtime, and what each held sibling repeat ended as. */
type LimitedRead = { readonly ended: readonly string[]; readonly read: (input: ReadInput) => Promise<readonly Decision[]> };

/** Input of `buildLimitedRead`. */
type BuildLimitedReadInput = LimitedRuntime;

/**
 * A reading that runs one agent job in a limiter slot, cancellable by the gate's signal. On `FAILED_CASE`, round 1
 * passes so confirmation repeats 2 and 3 start together; repeat 3 holds the limiter slot while repeat 2 fails and
 * cancels it.
 */
function buildLimitedRead({ fake, limiter, runtime }: BuildLimitedReadInput): LimitedRead {
  const ended: string[] = [];
  const counts = new Map<string, number>();

  function isFull(): boolean {
    return fake.readHeld() === SLOTS;
  }

  function recordSeen(name: string): number {
    const seen = (counts.get(name) ?? 0) + 1;

    counts.set(name, seen);

    return seen;
  }

  type RecordEndedInput = Readonly<{ isHeldRepeat: boolean; outcome: AgentOutcome }>;

  function recordEnded({ isHeldRepeat, outcome }: RecordEndedInput): void {
    if (isHeldRepeat && 'failed' in outcome) {
      ended.push(outcome.failed.kind);
    }
  }

  async function read({ clauses, signal, tree }: ReadInput): Promise<readonly Decision[]> {
    const name = readCaseName({ tree });
    const seen = recordSeen(name);
    const isHeldRepeat = name === FAILED_CASE && seen === 3;
    const job = buildCaseJob({ isHeldRepeat, name });
    const outcome = await runInSlot({ job, limiter, runtime, signal });

    if (name === FAILED_CASE && seen === 2) {
      await waitUntil({ isDone: isFull });
    }

    recordEnded({ isHeldRepeat, outcome });

    const state = readState({ isPassingRoundOne: name === FAILED_CASE && seen === 1, outcome });

    return clauses.map((clause) => ({ clause, findings: [], state, why: 'read' }));
  }

  return { ended, read };
}

/** Input of `fillLimiter`. */
type FillLimiterInput = { readonly limiter: Limiter };

/** Runs `SLOTS` tasks that each wait until all of them run, which ends only when every slot is free. */
async function fillLimiter({ limiter }: FillLimiterInput): Promise<number> {
  const allRunning = Deferred.makeUnsafe<true>();
  const started: number[] = [];

  async function runTask(): Promise<true> {
    const done = Effect.succeed(true as const);
    const waiting = Deferred.await(allRunning);

    started.push(1);

    if (started.length === SLOTS) {
      Deferred.doneUnsafe(allRunning, done);
    }

    return await Effect.runPromise(waiting);
  }

  const slots = [...Array.from({ length: SLOTS }).keys()];
  const filling = Effect.forEach(slots, () => Effect.promise(async () => await limiter.run({ runTask })), { concurrency: SLOTS });

  await Effect.runPromise(filling);

  return started.length;
}

/** Starts the fake that holds the held sibling repeat's request, a runtime on it, and a limiter of `SLOTS` slots. */
async function openFullRuntime(): Promise<LimitedRuntime> {
  return await openLimitedRuntime({ holdOn: HELD_MARKER, maxJobs: SLOTS, turns: SUBMIT_HOLDS });
}

/** Clause gate/a-clause-whose-keeper-fails-the-exam-stays-unverified-and-the-receipt (a failed case ends the exam). */
async function checkCancelWhileFull(): Promise<void> {
  const { fake, limiter, runtime } = await openFullRuntime();
  const { ended, read } = buildLimitedRead({ fake, limiter, runtime });
  const { examined } = await runExamScenario({ overrides: { read }, rows: [] });
  const graded = readExam({ examined }).results.map((result) => result.case);
  const freed = await fillLimiter({ limiter });
  const held = fake.readHeld();

  await runtime.close();
  await fake.close();
  assert.deepEqual({ ended, freed, graded, held }, { ended: ['cancelled'], freed: SLOTS, graded: ['as-is', FAILED_CASE], held: SLOTS });
}

void describe('gate reading exam with a full limiter', () => {
  void it('ends the exam at a failed case, cancels the readings that fill the limiter, and frees every slot', async () => await checkCancelWhileFull());
});
