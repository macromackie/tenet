/** A scan whose dollar budget ends while keepers sharpen, run in-process against a fake provider. */
import { strict as assert } from 'node:assert';
import { join } from 'node:path';
import { env } from 'node:process';
import { describe, it, type TestContext } from 'node:test';
import { readAssetHashes, readContractPath } from 'tenet/cases';
import { type EngineEnvironment, runInProcessJob } from 'tenet/engine';
import type { Contract, Event, Request } from 'tenet/protocol';
import { type FakeTurn, type PlanTurnInput, startFakeProvider, TEST_PRICES } from '../agent/index.mts';
import { buildProject, SETTINGS } from '../jobs/index.mts';
import { type CheckedRun, readDone } from './read-done.mts';

/** Three keepers with 24 clauses between them: more sharpen jobs than the 16 that run at once. */
const CONTRACTS = [
  { name: 'alpha', size: 12 },
  { name: 'beta', size: 6 },
  { name: 'gamma', size: 6 },
] as const;

/** Each sharpen job writes this many check files, one a turn, before it runs commands until the budget ends. */
const WRITES = 4;

/** What each file-write turn reports it cost. */
const TURN_USD = 0.01;

/** What each post-write command turn reports it cost, so the budget ends before any job hits the 12-turn sharpen cap. */
const COMMAND_TURN_USD = 0.05;

/** Spent once the 16 running jobs have written their files and run a few commands, while 8 jobs still queue. */
const BUDGET_USD = 0.75;

/** Check files are large enough that hashing the checks folder overlaps another clause's removals. */
const PADDING = 'x'.repeat(2_000);

/** A scan that has not ended by then is stopped through its standard input, and the test fails on what it wrote. */
const LIMIT_MS = 60_000;

/** The project's one file, which every contract governs. */
const FILES = { 'src/value.txt': 'ok\n' } as const;

/** Finds the clause a sharpen job was asked about. */
const CLAUSE_PATTERN = /Clauses: (?<clause>[\w\-]+)\./v;

/** A command that ends at once, run by a sharpen job that has written its files. */
const RUN_TRUE = { call: { arguments: { argv: ['true'] }, tool: 'run' }, reportedUsd: COMMAND_TURN_USD } as const satisfies FakeTurn;

/** Any other job is answered in text, which no job of this scan accepts as its submission. */
const NOTHING = { reportedUsd: TURN_USD, text: 'nothing' } as const satisfies FakeTurn;

/** A sharpen job writes `WRITES` check files of its own clause, then runs commands and never submits. */
function planTurn({ body, turn }: PlanTurnInput): FakeTurn {
  const found = CLAUSE_PATTERN.exec(body)?.groups;
  const clause = found?.['clause'];

  if (!body.includes('"submit_checks"') || clause === undefined) {
    return NOTHING;
  }

  if (turn >= WRITES) {
    return RUN_TRUE;
  }

  const path = `checks/${clause}-${String(turn)}.sh`;

  return { call: { arguments: { content: `exit 0\n# ${PADDING}\n`, path }, tool: 'write' }, reportedUsd: TURN_USD };
}

/** One project and its contracts. */
type Built = { readonly contracts: readonly Contract[]; readonly root: string };

/** The contracts of one project, each with clauses that have no exam yet. */
async function buildContracts(context: TestContext): Promise<Built> {
  const contracts: Contract[] = [];
  let root = '';

  for (const { name, size } of CONTRACTS) {
    const indexes = [...Array.from({ length: size }).keys()];
    const clauses = indexes.map((index) => ({ hasExam: false, id: `${name}-${String(index)}` }));
    // oxlint-disable-next-line no-await-in-loop -- Every contract is written into the one project the first one made.
    const built = await buildProject({ clauses, context, files: FILES, name, ...(root !== '' && { root }) });

    ({ root } = built);

    contracts.push(built.contract);
  }

  return { contracts, root };
}

/** Input of `readLeftChecks`. */
type ReadLeftChecksInput = Built;

/** The check files left under every contract's `assets/checks/`. */
async function readLeftChecks({ contracts, root }: ReadLeftChecksInput): Promise<readonly string[]> {
  const left: string[] = [];

  for (const contract of contracts) {
    const assets = readContractPath({ contract, path: 'assets', root });
    // oxlint-disable-next-line no-await-in-loop -- The folders are read one after another.
    const hashes = await readAssetHashes({ assets, folders: ['checks'] });

    const paths = [...hashes.keys()];

    left.push(...paths);
  }

  return left;
}

/** Input of `listBudgetClauses`. */
type ListBudgetClausesInput = { readonly events: readonly Event[] };

/** The clauses an exam reported `unverified` because the budget was spent. */
function listBudgetClauses({ events }: ListBudgetClausesInput): ReadonlySet<string> {
  const cut = events.flatMap((event) => {
    if (event.event !== 'clause' || event.state !== 'unverified' || event.reason !== 'budget') {
      return [];
    }

    return [event.clause];
  });

  return new Set(cut);
}

/** Input of `checkEnded`. */
type CheckEndedInput = Built & { readonly run: CheckedRun };

/** The scan ended with `done`, every clause is `unverified` for the budget, and no check file the keepers wrote is left. */
async function checkEnded({ contracts, root, run }: CheckEndedInput): Promise<void> {
  const { done, events } = run;
  const ids = contracts.flatMap((contract) => contract.clauses.map((clause) => clause.id));
  const expectedIds = new Set(ids);
  const cut = listBudgetClauses({ events });
  const left = await readLeftChecks({ contracts, root });

  assert.equal(done.ok, true);
  assert.deepEqual(cut, expectedIds);
  assert.deepEqual(left, []);
}

/** Input of `runScan`. `ended` aborts when the test has ended, so the scan's timeout stops with it. */
type RunScanInput = Built & { readonly baseUrl: string; readonly ended: AbortSignal };

type RestoreProviderEnvInput = { readonly baseUrl?: string; readonly key?: string };

function applyProviderEnv(baseUrl: string): RestoreProviderEnvInput {
  const existingUrl = env['OPENROUTER_BASE_URL'];
  const existingKey = env['OPENROUTER_API_KEY'];

  Reflect.set(env, 'OPENROUTER_API_KEY', 'fake');
  Reflect.set(env, 'OPENROUTER_BASE_URL', baseUrl);

  return { ...(existingUrl !== undefined && { baseUrl: existingUrl }), ...(existingKey !== undefined && { key: existingKey }) };
}

function restoreProviderEnv({ baseUrl, key }: RestoreProviderEnvInput): void {
  if (key === undefined) {
    Reflect.deleteProperty(env, 'OPENROUTER_API_KEY');
  } else {
    Reflect.set(env, 'OPENROUTER_API_KEY', key);
  }

  if (baseUrl === undefined) {
    Reflect.deleteProperty(env, 'OPENROUTER_BASE_URL');
  } else {
    Reflect.set(env, 'OPENROUTER_BASE_URL', baseUrl);
  }
}

/** Runs one scan in-process on the fake provider, cancelling if the test ends. */
async function runScan({ baseUrl, contracts, ended, root }: RunScanInput): Promise<CheckedRun> {
  const settings = { ...SETTINGS, budget_usd: BUDGET_USD };
  const request: Request<'scan'> = { contracts, job: 'scan', payload: { files: Object.keys(FILES), paths: [] }, protocol: 1, root, settings, state_dir: join(root, '.tenet') };
  const environment: EngineEnvironment = { hasModelKey: true, isAttended: false, models: {}, today: '2026-01-01' };
  const events: Event[] = [];
  const previous = applyProviderEnv(baseUrl);

  function emit(event: Event): void {
    events.push(event);
  }

  try {
    await runInProcessJob({ allowModel: true, emit, environment, request, signal: ended });
  } finally {
    restoreProviderEnv(previous);
  }

  return readDone({ events });
}

/**
 * Clause: keepers/no-model-request-starts-once-the-run-s-dollar-budget-is-spent (the budget ends while 16 sharpen jobs
 * run and 8 queue). Clause: keepers/many-keepers-run-at-once-bounded-by-one-concurrency-limit.
 */
async function checkScanEnds(context: TestContext): Promise<void> {
  const built = await buildContracts(context);
  const models = Object.values(SETTINGS.models);
  const fake = await startFakeProvider({ models, planTurn, prices: TEST_PRICES, turns: [] });

  const ending = new AbortController();

  context.after(fake.close);
  context.after(() => {
    ending.abort();
  });

  const run = await runScan({ ...built, baseUrl: fake.baseUrl, ended: ending.signal });

  await checkEnded({ ...built, run });
}

void describe('a scan whose budget ends while keepers sharpen', () => {
  void it('ends with done and every clause unverified for the budget', { timeout: 2 * LIMIT_MS }, async (context) => await checkScanEnds(context));
});
