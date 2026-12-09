/** The exam run at once: the scripts of one contract share an 8-slot lane, and a spent budget starts no new conversation. */
import { strict as assert } from 'node:assert';
import { describe, it, type TestContext } from 'node:test';
import { Deferred, Effect } from 'effect';
import { runContractExams } from 'tenet/jobs';
import type { Contract, Decision, Isolated, RunIsolated } from 'tenet/protocol';
import { buildCases, buildExamineRequest, buildProject, type CheckSpec, type KeeperCheckInput, openTestPorts } from './support/index.mts';

const PASSING: Isolated = { ended: 'exit', exit: 0, ms: 0, output: '', truncated: false };
const OPEN_GATE = Effect.succeed(true as const);
const BARRIER_TIMEOUT_MS = 2_000;
const EXTRA_SLOT_SETTLE_MS = 10;

const CHECK = { body: 'exit 0\n', name: 'check.sh' } as const satisfies CheckSpec;

const NINE_CLAUSES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'] as const;
const TWO_CLAUSES = ['a', 'b'] as const;

type ReadOwnerInput = { readonly clause: string; readonly contract: Contract; readonly suffix: string };

function readOwner({ clause, contract, suffix }: ReadOwnerInput): Contract {
  if (suffix === '') {
    return contract;
  }

  return { ...contract, name: `${contract.name}${suffix}-${clause}` };
}

/** Input of `buildLaneProbe`. `barrierAt` callers must overlap before the barrier opens; extra callers are given a brief window to prove they remain blocked. */
type BuildLaneProbeInput = { readonly barrierAt: number; readonly hasOverflow: boolean };

/** A fake sandbox that proves `barrierAt` checks overlap while tracking peak concurrency. */
type LaneProbe = { readonly readPeak: () => number; readonly runIsolated: RunIsolated };

function buildLaneProbe({ barrierAt, hasOverflow }: BuildLaneProbeInput): LaneProbe {
  const release = Deferred.makeUnsafe<true>();
  let inFlight = 0;
  let peak = 0;
  let isReleasing = false;

  function scheduleRelease(): void {
    if (isReleasing) {
      return;
    }

    isReleasing = true;

    if (!hasOverflow) {
      Deferred.doneUnsafe(release, OPEN_GATE);

      return;
    }

    const pause = Effect.sleep(EXTRA_SLOT_SETTLE_MS);

    const open = Effect.sync(() => {
      Deferred.doneUnsafe(release, OPEN_GATE);
    });

    const delayed = Effect.andThen(pause, open);

    void Effect.runPromise(delayed);
  }

  async function runIsolated(): Promise<Isolated> {
    inFlight += 1;
    peak = Math.max(peak, inFlight);

    try {
      if (inFlight >= barrierAt) {
        scheduleRelease();
      }

      const opened = Deferred.await(release);
      const waiting = Effect.timeout(opened, BARRIER_TIMEOUT_MS);

      await Effect.runPromise(waiting);
    } finally {
      inFlight -= 1;
    }

    return PASSING;
  }

  function readPeak(): number {
    return peak;
  }

  return { readPeak, runIsolated };
}

/** Input of `measurePeakConcurrency`. `clauseIds` are the clauses to run together, and `suffix` separates contract lanes. */
type MeasurePeakConcurrencyInput = { readonly barrierAt: number; readonly clauseIds: readonly string[]; readonly context: TestContext; readonly suffix: string };

/** Runs the check of every listed clause through its own gate at once, and returns peak simultaneous sandbox calls. */
async function measurePeakConcurrency({ barrierAt, clauseIds, context, suffix }: MeasurePeakConcurrencyInput): Promise<number> {
  const clauses = clauseIds.map((id) => ({ checks: [CHECK], id }));
  const { contract, root } = await buildProject({ clauses, context, files: { 'src/value.txt': 'ok\n' } });
  const request = buildExamineRequest({ contracts: [contract], payload: { clauses: { [contract.name]: [...clauseIds] }, sharpen: false }, root });
  const probe = buildLaneProbe({ barrierAt, hasOverflow: clauseIds.length > barrierAt });
  const { ports } = openTestPorts({ request, runIsolated: probe.runIsolated });

  async function runOne(clause: string): Promise<void> {
    const owner = readOwner({ clause, contract, suffix });
    const checks = contract.receipt?.clauses[clause]?.checks ?? [];
    const gate = ports.buildGate({ clause, contract: owner });

    await gate.runChecks({ checks, tree: { root } });
  }

  const running = Effect.forEach(clauseIds, (clause) => Effect.promise(async () => await runOne(clause)), { concurrency: clauseIds.length });

  await Effect.runPromise(running);

  return probe.readPeak();
}

async function checkTwoGatesOfOneContract(context: TestContext): Promise<void> {
  const pairInOne = await measurePeakConcurrency({ barrierAt: 2, clauseIds: TWO_CLAUSES, context, suffix: '' });
  const nineInOne = await measurePeakConcurrency({ barrierAt: 8, clauseIds: NINE_CLAUSES, context, suffix: '' });
  const twoContracts = await measurePeakConcurrency({ barrierAt: 2, clauseIds: TWO_CLAUSES, context, suffix: '-other' });

  assert.deepEqual([pairInOne, nineInOne, twoContracts], [2, 8, 2]);
}

/** The keeper readings that may start before the budget counts as spent. */
const AFFORDED = 2;

/** The events that end a clause's exam. */
const ENDINGS: ReadonlySet<string> = new Set(['clause', 'receipt']);

/** Input of `readHolds`: the input of the keeper's `check` job. */
type ReadHoldsInput = KeeperCheckInput;

/** A reading that says the clause holds. */
function readHolds({ clauses }: ReadHoldsInput): readonly Decision[] {
  return clauses.map((clause) => ({ clause, findings: [], state: 'holds', why: 'fake' }));
}

async function checkOnceBudgetIsSpentNo(context: TestContext): Promise<void> {
  const project = await buildProject({ clauses: [{ hasExam: false, id: 'money' }], context, files: { 'src/value.txt': 'ok\n' } });
  const { contract, root } = project;
  const request = buildExamineRequest({ contracts: [contract], payload: { clauses: { [contract.name]: ['money'] }, sharpen: true }, root });
  const cases = buildCases({ clause: 'money' });
  const { calls, events, ports } = openTestPorts({ request, script: { cases, check: readHolds, spentAfterChecks: AFFORDED } });

  await runContractExams({ feedback: [], listedFirst: [], ports, selected: [{ contract, ids: ['money'] }], shouldSharpen: true });

  const ended = events.flatMap((event) => {
    if (ENDINGS.has(event.event)) {
      return [event.event];
    }

    return [];
  });

  const verdict = events.find((event) => event.event === 'clause');

  assert.ok(verdict?.event === 'clause');
  assert.deepEqual(
    { checks: calls.check.length, ended, reason: verdict.reason, sharpens: calls.sharpen.length, state: verdict.state },
    { checks: AFFORDED, ended: ['clause'], reason: 'budget', sharpens: 1, state: 'unverified' },
  );
}

const REWRITE_CASE = { edits: [{ find: 'ok', path: 'src/value.txt', replace: 'ok ' }] } as const;

async function checkRedBaselineSkipsRewriteSuiteRejection(context: TestContext): Promise<void> {
  const { contract, root } = await buildProject({ clauses: [{ hasExam: false, id: 'suite' }], context, files: { 'src/value.txt': 'ok\n' } });
  const baseRequest = buildExamineRequest({ contracts: [contract], payload: { clauses: { [contract.name]: ['suite'] }, sharpen: false }, root });
  const request = { ...baseRequest, settings: { ...baseRequest.settings, fixed: { suite: 'exit 1' } } };
  const gate = openTestPorts({ request }).ports.buildGate({ clause: 'suite', contract });

  assert.equal(gate.runSuite._tag, 'Some');

  const first = await gate.runSuite.value({ tree: { case: REWRITE_CASE, root } });
  const second = await gate.runSuite.value({ tree: { case: REWRITE_CASE, root } });

  assert.deepEqual([first.hasPassed, second.hasPassed], [true, true]);
}

void describe('exam parallel', () => {
  // Clause sandbox (checks of one contract run in parallel up to the 8-slot lane, and gates of two contracts run together)
  void it('checks of one contract share an 8-slot lane and gates of two contracts run them together', async (context) => await checkTwoGatesOfOneContract(context));
  // Clause keepers/no-model-request-starts-once-the-run-s-dollar-budget-is-spent (the exam's readings run at once)
  void it('once the budget is spent no further reading or sharpen starts, though every reading was asked at once', async (context) => await checkOnceBudgetIsSpentNo(context));
  void it('skips rejecting rewrites when the configured fixed suite already fails on baseline code', async (context) => await checkRedBaselineSkipsRewriteSuiteRejection(context));
});
