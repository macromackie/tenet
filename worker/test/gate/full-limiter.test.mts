/**
 * A failed case cancels the readings of later cases while they hold every slot of the limiter, through the real agent
 * runtime: the exam ends, each cancelled reading ends `cancelled`, and every slot is free again.
 */
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { Deferred, Effect } from 'effect';
import type { Limiter } from '../../agent/index.mts';
import type { ReadInput } from '../../gate/index.mts';
import type { AgentOutcome, Decision, State } from '../../protocol/index.mts';
import { buildJob, type LimitedRuntime, openLimitedRuntime, runInSlot, waitUntil } from '../agent/index.mts';
import { readCaseName, readExam, runExamScenario } from './support/index.mts';

/** The case whose readings the fake holds open until they are cancelled. */
const HELD_CASE = 'trunc-for-floor';

/** The case whose readings give a wrong answer, which fails the exam. */
const FAILED_CASE = 'ceil-instead-of-floor';

/** The slots of the limiter: exactly the readings of the held case, so they fill it. */
const SLOTS = 3;

/** Every reading the fake answers says the clause holds, which is wrong on the failed case. */
const SUBMIT_HOLDS = [{ call: { arguments: { state: 'holds' }, tool: 'submit' } }] as const;

/** The state a submitted reading gives, or `unverified` for one that failed. */
function readState(outcome: AgentOutcome): State {
  if ('failed' in outcome) {
    return 'unverified';
  }

  return 'holds';
}

/** The reading on the real runtime, and what each reading of the held case ended as. */
type LimitedRead = { readonly ended: readonly string[]; readonly read: (input: ReadInput) => Promise<readonly Decision[]> };

/** Input of `buildLimitedRead`. */
type BuildLimitedReadInput = LimitedRuntime;

/**
 * A reading that runs one agent job in a limiter slot, cancellable by the gate's signal. The failed case answers only
 * once the held case's readings fill every slot, so the cancel comes while the limiter is full.
 */
function buildLimitedRead({ fake, limiter, runtime }: BuildLimitedReadInput): LimitedRead {
  const ended: string[] = [];

  function isFull(): boolean {
    return fake.readHeld() === SLOTS;
  }

  async function read({ clauses, signal, tree }: ReadInput): Promise<readonly Decision[]> {
    const name = readCaseName({ tree });
    const job = buildJob({ message: `Read the case ${name}.` });
    const outcome = await runInSlot({ job, limiter, runtime, signal });

    if (name === FAILED_CASE) {
      await waitUntil({ isDone: isFull });
    }

    if (name === HELD_CASE && 'failed' in outcome) {
      ended.push(outcome.failed.kind);
    }

    return clauses.map((clause) => ({ clause, findings: [], state: readState(outcome), why: 'read' }));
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

/** Starts the fake that holds the held case's requests, a runtime on it, and a limiter of `SLOTS` slots. */
async function openFullRuntime(): Promise<LimitedRuntime> {
  return await openLimitedRuntime({ holdOn: HELD_CASE, maxJobs: SLOTS, turns: SUBMIT_HOLDS });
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
  assert.deepEqual({ ended, freed, graded, held }, { ended: ['cancelled', 'cancelled', 'cancelled'], freed: SLOTS, graded: ['as-is', FAILED_CASE], held: SLOTS });
}

void describe('gate reading exam with a full limiter', () => {
  void it('ends the exam at a failed case, cancels the readings that fill the limiter, and frees every slot', async () => await checkCancelWhileFull());
});
