/** The exam run at once: the scripts of one contract go one after another, and a spent budget starts no new conversation. */
import { strict as assert } from 'node:assert';
import { performance } from 'node:perf_hooks';
import { describe, it, type TestContext } from 'node:test';
import { Effect } from 'effect';
import { runContractExams } from 'tenet/jobs';
import type { Contract, Decision } from 'tenet/protocol';
import { buildCases, buildExamineRequest, buildProject, type CheckSpec, type KeeperCheckInput, openTestPorts } from './support/index.mts';

/** How long each check sleeps, in seconds. */
const SLEEP_SECONDS = 0.4;

/** The least gap between two finishes that shows the second check waited for the first, in milliseconds. */
const WAITED_MS = 300;

const SLOW = { body: `sleep ${String(SLEEP_SECONDS)}\n`, name: 'slow.sh' } as const satisfies CheckSpec;

const FIVE_CLAUSES = ['a', 'b', 'c', 'd', 'e'] as const;
const TWO_CLAUSES = ['a', 'b'] as const;

type ReadOwnerInput = { readonly clause: string; readonly contract: Contract; readonly suffix: string };

function readOwner({ clause, contract, suffix }: ReadOwnerInput): Contract {
  if (suffix === '') {
    return contract;
  }

  return { ...contract, name: `${contract.name}${suffix}-${clause}` };
}

/** Input of `measureFinishGap`. `clauseIds` are the clauses to run together, and `suffix` separates contract lanes. */
type MeasureFinishGapInput = { readonly clauseIds: readonly string[]; readonly context: TestContext; readonly suffix: string };

/**
 * Runs the slow check of every listed clause through its own gate at once, and returns how far apart the first and
 * last finished. With a non-empty `suffix`, each clause gets its own contract name and lane.
 */
async function measureFinishGap({ clauseIds, context, suffix }: MeasureFinishGapInput): Promise<number> {
  const clauses = clauseIds.map((id) => ({ checks: [SLOW], id }));
  const project = await buildProject({ clauses, context, files: { 'src/value.txt': 'ok\n' } });
  const { contract, root } = project;
  const request = buildExamineRequest({ contracts: [contract], payload: { clauses: { [contract.name]: [...clauseIds] }, sharpen: false }, root });
  const { ports } = openTestPorts({ request });

  async function runOne(clause: string): Promise<number> {
    const owner = readOwner({ clause, contract, suffix });
    const checks = contract.receipt?.clauses[clause]?.checks ?? [];
    const gate = ports.buildGate({ clause, contract: owner });

    await gate.runChecks({ checks, tree: { root } });

    return performance.now();
  }

  const running = Effect.forEach(clauseIds, (clause) => Effect.promise(async () => await runOne(clause)), { concurrency: clauseIds.length });
  const finishes = await Effect.runPromise(running);

  return Math.max(...finishes) - Math.min(...finishes);
}

async function checkTwoGatesOfOneContract(context: TestContext): Promise<void> {
  const pairInOne = await measureFinishGap({ clauseIds: TWO_CLAUSES, context, suffix: '' });
  const fiveInOne = await measureFinishGap({ clauseIds: FIVE_CLAUSES, context, suffix: '' });
  const twoContracts = await measureFinishGap({ clauseIds: TWO_CLAUSES, context, suffix: '-other' });

  assert.ok(pairInOne < WAITED_MS, 'two checks of one contract run in parallel inside the 4-slot lane');
  assert.ok(fiveInOne >= WAITED_MS, 'a fifth check of one contract waits behind the 4-slot lane');
  assert.ok(twoContracts < WAITED_MS, 'checks of two contracts ran at the same time');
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
  // Clause sandbox (checks of one contract run in parallel up to the 4-slot lane, and gates of two contracts run together)
  void it('checks of one contract share a 4-slot lane and gates of two contracts run them together', async (context) => await checkTwoGatesOfOneContract(context));
  // Clause keepers/no-model-request-starts-once-the-run-s-dollar-budget-is-spent (the exam's readings run at once)
  void it('once the budget is spent no further reading or sharpen starts, though every reading was asked at once', async (context) => await checkOnceBudgetIsSpentNo(context));
  void it('skips rejecting rewrites when the configured fixed suite already fails on baseline code', async (context) => await checkRedBaselineSkipsRewriteSuiteRejection(context));
});
