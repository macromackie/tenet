/** A scan spends a short budget on whole clauses, in contract and document order, so it examines a share of them. */
import { strict as assert } from 'node:assert';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { Effect, Option } from 'effect';
import { readAssetHashes, readContractPath } from '../../cases/index.mts';
import { applyReceipts, type WriteClauseCasesInput } from '../../jobs/index.mts';
import type { Contract, Event, ProposedCheck } from '../../protocol/index.mts';
import { buildCases, buildOrderedProject, type FakeScript, type KeeperSharpenInput, type OrderedProject, type OrderedScan, PASSING, runOrderedScan } from './support/index.mts';

/** Three contracts with 24 clauses between them, in request order. */
const SIZES = [
  { name: 'alpha', size: 4 },
  { name: 'beta', size: 8 },
  { name: 'gamma', size: 12 },
] as const;

/** What the examiner's cases of one clause cost, and what its keeper's sharpen costs. A script settles the exam, which asks no model. */
const STEP_USD = 0.125;

/** A budget that covers 9 clauses, at two steps each, and not 10. */
const NINE_CLAUSES_USD = 2.375;

/**
 * A budget below the cost of one clause, and below its first step: a request that starts before the budget is spent
 * runs to its end, so a budget that covers the cases would still let their clause's sharpen start.
 */
const BELOW_ONE_CLAUSE_USD = 0.0625;

/**
 * The fewest clauses a budget that covers 9 examines. Not exactly 9: the expected cost of a clause counts the spend of
 * the clauses in flight against the finished ones, so it errs on the high side and may leave a clause or two unstarted.
 */
const FEWEST_EXAMINED = 7;

/** Before any clause has finished, at most this many start when the budget is short. */
const FIRST_CLAUSES = 4;

/** Every clause of a project with no budget limit starts at once, as every clause of a contract started before. */
const ALL_CLAUSES = 24;

/** The check every keeper of one contract writes, which its clauses share. */
const CHECK_PATH = 'checks/passing.sh';

/** The run of that check. */
const CHECK_RUN = ['/bin/sh', '{assets}/checks/passing.sh'] as const;

/** What a clause the budget stopped reports. */
const BUDGET = 'unverified budget';

/** The contracts' check folders are read one after another. */
const READ_CONCURRENCY = 1;

/** Input of `buildScript`. Without `budgetUsd` there is no limit. */
type BuildScriptInput = OrderedProject & { readonly budgetUsd?: number };

/** Input of the fake examiner's cases. */
type ReadCasesInput = WriteClauseCasesInput;

/** Input of the fake keeper's sharpen. */
type WriteCheckInput = KeeperSharpenInput;

/** Writes the check the clauses of one contract share. */
async function writeShared(path: string): Promise<void> {
  const folder = dirname(path);

  await mkdir(folder, { recursive: true });
  await writeFile(path, PASSING.body);
}

/** The examiner's cases of one clause, which the shared check passes. */
function readCases({ clause }: ReadCasesInput): ReturnType<typeof buildCases> {
  return buildCases({ clause: clause.id });
}

/**
 * Fakes whose cases and sharpen each cost `STEP_USD`. The examiner writes cases the shared check passes, and each keeper
 * writes its contract's check once, which every sharpen waits for before it proposes the check.
 */
function buildScript({ budgetUsd, contracts, root }: BuildScriptInput): FakeScript {
  const writes = new Map<string, Promise<void>>();

  async function writeCheck({ clauses }: WriteCheckInput): Promise<readonly ProposedCheck[]> {
    const found = contracts.find((one) => one.clauses.some((clause) => clauses.includes(clause.id)));
    const owner = Option.fromUndefinedOr(found);
    const contract = Option.getOrThrow(owner);
    const path = readContractPath({ contract, path: `assets/${CHECK_PATH}`, root });
    const writing = writes.get(path) ?? writeShared(path);

    writes.set(path, writing);
    await writing;

    return clauses.map((clause): ProposedCheck => ({ clause, files: [CHECK_PATH], run: CHECK_RUN }));
  }

  return { ...(budgetUsd !== undefined && { budgetUsd }), casesCostUsd: STEP_USD, listChecks: writeCheck, readCases, sharpenCostUsd: STEP_USD };
}

/** Input of `listIds`. */
type ListIdsInput = { readonly contracts: readonly Contract[] };

/** Every clause id, in contract and then document order. */
function listIds({ contracts }: ListIdsInput): readonly string[] {
  return contracts.flatMap((contract) => contract.clauses.map((clause) => clause.id));
}

/** Input of `readLastEntries`. */
type ReadLastEntriesInput = { readonly events: readonly Event[] };

/** Each clause's last `receipt` event, as whether its exam passed, and its last `clause` event, as its state and reason. */
type LastEntries = { readonly clauseStates: ReadonlyMap<string, string>; readonly passedClauses: ReadonlyMap<string, boolean> };

/** Reads each clause's last `receipt` and `clause` events. */
function readLastEntries({ events }: ReadLastEntriesInput): LastEntries {
  const passedClauses = new Map<string, boolean>();
  const clauseStates = new Map<string, string>();

  for (const event of events) {
    if (event.event === 'receipt') {
      passedClauses.set(event.clause, event.entry.exam?.passed === true);
    }

    if (event.event === 'clause') {
      const state = `${event.state} ${event.reason ?? ''}`.trim();

      clauseStates.set(event.clause, state);
    }
  }

  return { clauseStates, passedClauses };
}

/** Input of `listLeftChecks`. */
type ListLeftChecksInput = OrderedProject;

/** The check files left under each contract's `assets/`, as `<contract>/<path>`. */
async function listLeftChecks({ contracts, root }: ListLeftChecksInput): Promise<readonly string[]> {
  async function listContract(contract: Contract): Promise<readonly string[]> {
    const assets = readContractPath({ contract, path: 'assets', root });
    const hashes = await readAssetHashes({ assets, folders: ['checks'] });
    const paths = [...hashes.keys()];

    return paths.map((path) => `${contract.name}/${path}`);
  }

  const listing = Effect.forEach(contracts, (contract) => Effect.promise(async () => await listContract(contract)), { concurrency: READ_CONCURRENCY });
  const listed = await Effect.runPromise(listing);

  return listed.flat();
}

/** Input of `summarize`. */
type SummarizeInput = OrderedProject & { readonly scan: OrderedScan };

/** What a scan left: its error, the clauses whose exam passed, the other clauses' reports, and the check files left. */
type Summary = { readonly error: string; readonly left: readonly string[]; readonly others: readonly string[]; readonly passed: readonly string[] };

/** Summarizes a scan of the project. */
async function summarize({ contracts, root, scan }: SummarizeInput): Promise<Summary> {
  const { clauseStates, passedClauses } = readLastEntries(scan);
  const ids = listIds({ contracts });
  const examined = ids.filter((id) => passedClauses.get(id) === true);
  const others = ids.filter((id) => passedClauses.get(id) !== true).map((id) => clauseStates.get(id) ?? 'nothing');
  const left = await listLeftChecks({ contracts, root });

  return { error: scan.error._tag, left, others, passed: examined };
}

/** Input of `listOwnChecks`. */
type ListOwnChecksInput = OrderedProject & { readonly passed: readonly string[] };

/** The check file of each contract with a clause whose exam passed, as `listLeftChecks` lists it. */
function listOwnChecks({ contracts, passed }: ListOwnChecksInput): readonly string[] {
  const owners = contracts.filter((contract) => contract.clauses.some((clause) => passed.includes(clause.id)));

  return owners.map((contract) => `${contract.name}/${CHECK_PATH}`);
}

/** A scan of a new project, and what it left. */
type FreshScan = { readonly ids: readonly string[]; readonly project: OrderedProject; readonly scan: OrderedScan; readonly summary: Summary };

/** Input of `runFreshScan`. Without `budgetUsd` there is no limit. */
type RunFreshScanInput = { readonly budgetUsd?: number; readonly context: TestContext };

/** Scans a new project of three contracts on the fakes. */
async function runFreshScan({ budgetUsd, context }: RunFreshScanInput): Promise<FreshScan> {
  const project = await buildOrderedProject({ context, sizes: SIZES });
  const script = buildScript({ ...project, ...(budgetUsd !== undefined && { budgetUsd }) });
  const scan = await runOrderedScan({ ...project, script });
  const summary = await summarize({ ...project, scan });
  const ids = listIds(project);

  return { ids, project, scan, summary };
}

/**
 * Clause lead/tenet-scan-examines-again-a-clause-whose-exam-failed-or-whose (a short budget starts clauses in order).
 * Clause clause-state/every-clause-has-exactly-one-state-holds-violated-or-unverified (a clause never started is `budget`).
 */
async function checkShortBudget(context: TestContext): Promise<void> {
  const { ids, project, summary } = await runFreshScan({ budgetUsd: NINE_CLAUSES_USD, context });
  const count = summary.passed.length;
  const left = listOwnChecks({ ...project, passed: summary.passed });
  const others = ids.slice(count).map(() => BUDGET);
  const passed = ids.slice(0, count);
  const expected = { error: 'None', left, others, passed };

  assert.ok(count >= FEWEST_EXAMINED);
  assert.deepEqual(summary, expected);
}

/** Clause keepers/many-keepers-run-at-once-bounded-by-one-concurrency-limit (no budget limit starts every clause at once). */
async function checkNoLimit(context: TestContext): Promise<void> {
  const { ids, scan, summary } = await runFreshScan({ context });
  const actual = [summary.passed, summary.others, scan.mostInFlight];
  const expected = [ids, [], ALL_CLAUSES];

  assert.deepEqual(actual, expected);
}

/** Clause keepers/no-model-request-starts-once-the-run-s-dollar-budget-is-spent (a budget below one clause). */
async function checkBelowOneClause(context: TestContext): Promise<void> {
  const { ids, scan, summary } = await runFreshScan({ budgetUsd: BELOW_ONE_CLAUSE_USD, context });
  const started = [scan.started.length <= FIRST_CLAUSES, scan.calls.writeCases.length <= FIRST_CLAUSES];
  const others = ids.map(() => BUDGET);
  const actual = [summary.error, summary.passed, summary.others, started];
  const expected = ['None', [], others, [true, true]];

  assert.deepEqual(actual, expected);
}

/** Clause lead/tenet-scan-examines-again-a-clause-whose-exam-failed-or-whose (the next scan examines what the budget left). */
async function checkNextScan(context: TestContext): Promise<void> {
  const short = await runFreshScan({ budgetUsd: NINE_CLAUSES_USD, context });
  const contracts = short.project.contracts.map((contract) => applyReceipts({ contract, events: short.scan.events }));
  const next: OrderedProject = { contracts, root: short.project.root };
  const script = buildScript(next);
  const scan = await runOrderedScan({ ...next, script });
  const left = short.ids.filter((id) => !short.summary.passed.includes(id));
  const summary = await summarize({ ...next, scan });
  const actual = [scan.started, summary.passed, summary.others];
  const expected = [left, left, short.summary.passed.map(() => 'holds')];

  assert.deepEqual(actual, expected);
}

void describe('a scan on a short budget', () => {
  void it('examines whole clauses in contract and document order and reports the rest budget', async (context) => await checkShortBudget(context));
  void it('starts every clause at once with no budget limit', async (context) => await checkNoLimit(context));
  void it('starts at most the first few clauses on a budget below one clause', async (context) => await checkBelowOneClause(context));
  void it('leaves the next scan the clauses the budget did not reach, in order', async (context) => await checkNextScan(context));
});
