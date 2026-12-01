/** The exam run at once: the scripts of one contract go one after another, and a spent budget starts no new conversation. */
import { strict as assert } from 'node:assert';
import { performance } from 'node:perf_hooks';
import { describe, it, type TestContext } from 'node:test';
import { Effect } from 'effect';
import { runContractExams } from '../../jobs/index.mts';
import type { Contract, Decision } from '../../protocol/index.mts';
import { buildCases, buildExamineRequest, buildProject, type CheckSpec, type KeeperCheckInput, openTestPorts } from './support/index.mts';

/** How long each check sleeps, in seconds. */
const SLEEP_SECONDS = 0.4;

/** The least gap between two finishes that shows the second check waited for the first, in milliseconds. */
const WAITED_MS = 300;

const SLOW = { body: `sleep ${String(SLEEP_SECONDS)}\n`, name: 'slow.sh' } as const satisfies CheckSpec;

const CLAUSES = ['a', 'b'] as const;

/** Input of `measureFinishGap`. `suffix` is added to the contract's name for the second clause's gate. */
type MeasureFinishGapInput = { readonly context: TestContext; readonly suffix: string };

/**
 * Runs the slow check of both clauses through their own gates at once, and returns how far apart the two finished.
 * With a `suffix` the second gate is built for a copy of the contract under another name, so it has its own lane.
 */
async function measureFinishGap({ context, suffix }: MeasureFinishGapInput): Promise<number> {
  const clauses = CLAUSES.map((id) => ({ checks: [SLOW], id }));
  const project = await buildProject({ clauses, context, files: { 'src/value.txt': 'ok\n' } });
  const { contract, root } = project;
  const request = buildExamineRequest({ contracts: [contract], payload: { clauses: { [contract.name]: [...CLAUSES] }, sharpen: false }, root });
  const { ports } = openTestPorts({ request });
  const owners = new Map<string, Contract>([['a', contract], ['b', { ...contract, name: `${contract.name}${suffix}` }]]);

  async function runOne(clause: string): Promise<number> {
    const owner = owners.get(clause) ?? contract;
    const checks = contract.receipt?.clauses[clause]?.checks ?? [];
    const gate = ports.buildGate({ clause, contract: owner });

    await gate.runChecks({ checks, tree: { root } });

    return performance.now();
  }

  const running = Effect.forEach(CLAUSES, (clause) => Effect.promise(async () => await runOne(clause)), { concurrency: CLAUSES.length });
  const finishes = await Effect.runPromise(running);

  return Math.max(...finishes) - Math.min(...finishes);
}

async function checkTwoGatesOfOneContract(context: TestContext): Promise<void> {
  const together = await measureFinishGap({ context, suffix: '-other' });
  const lane = await measureFinishGap({ context, suffix: '' });

  assert.ok(lane >= WAITED_MS, 'the second check of one contract waited for the first');
  assert.ok(together < WAITED_MS, 'checks of two contracts ran at the same time');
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

void describe('exam parallel', () => {
  // Clause sandbox (the checks of one contract never run at the same time)
  void it('two gates of one contract run their checks one after another, and gates of two contracts run them together', async (context) => await checkTwoGatesOfOneContract(context));
  // Clause keepers/no-model-request-starts-once-the-run-s-dollar-budget-is-spent (the exam's readings run at once)
  void it('once the budget is spent no further reading or sharpen starts, though every reading was asked at once', async (context) => await checkOnceBudgetIsSpentNo(context));
});
