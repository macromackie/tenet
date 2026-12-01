/** A keeper starts its agent jobs in the order they were asked for, and never runs more than its limit at once. */
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { Effect } from 'effect';
import { createLimiter } from '../../agent/index.mts';
import { createKeepers, type OpenedTree, type OpenTreeInput } from '../../keeper/index.mts';
import type { AgentInput, AgentOutcome, Contract, Isolated, Keeper } from '../../protocol/index.mts';
import { buildContract } from './support/index.mts';

/** The checks asked for at once. */
const ASKED = 6;

/** The jobs that may run at once. */
const MAX_JOBS = 2;

/** How long one agent job takes, in milliseconds. */
const JOB_MS = 15;

/** How much longer an earlier tree takes to open than the next, in milliseconds. */
const OPEN_STEP_MS = 10;

const ORDERS = [...Array.from({ length: ASKED }).keys()];

const NO_SUBMISSION = { costUsd: 0, failed: { kind: 'no_submission', message: 'fake' }, turns: 1 } as const satisfies AgentOutcome;

const EXIT_ZERO = { ended: 'exit', exit: 0, ms: 1, output: 'ok', truncated: false } as const satisfies Isolated;

/** What the fake agent saw: the message of each job in the order it started, and the most jobs that ran at once. */
class JobLog {
  readonly #messages: string[] = [];
  readonly #state: { most: number; running: number } = { most: 0, running: 0 };

  /** Marks one job as started. */
  start(job: AgentInput): void {
    this.#messages.push(job.message);

    this.#state.running += 1;
    this.#state.most = Math.max(this.#state.most, this.#state.running);
  }

  /** Marks one job as finished. */
  finish(): void {
    this.#state.running -= 1;
  }

  /** The messages of the jobs, in the order they started. */
  readMessages(): readonly string[] {
    return this.#messages;
  }

  /** The most jobs that ran at once. */
  readMost(): number {
    return this.#state.most;
  }
}

/** The fake agent: each job takes the same time and submits nothing. A job's message names the order it was asked in. */
function buildRunAgent(log: JobLog): (job: AgentInput) => Promise<AgentOutcome> {
  return async function runAgent(job: AgentInput): Promise<AgentOutcome> {
    const pause = Effect.sleep(JOB_MS);

    log.start(job);
    await Effect.runPromise(pause);
    log.finish();

    return NO_SUBMISSION;
  };
}

/** A fake tree has no folder to remove. */
async function closeTree(): Promise<void> {
  await Promise.resolve();
}

/** A tree whose root names the order it was asked in; an earlier tree takes longer to open. */
async function openTree({ tree }: OpenTreeInput): Promise<OpenedTree> {
  const order = Number(tree.root);
  const pause = Effect.sleep((ASKED - order) * OPEN_STEP_MS);

  await Effect.runPromise(pause);

  return { close: closeTree, root: tree.root };
}

async function runIsolated(): Promise<Isolated> {
  return await Promise.resolve(EXIT_ZERO);
}

function ignoreEvent(): void {
  // The test looks only at the agent jobs.
}

/** A keeper of a small contract, over the fakes. */
type OpenedKeeper = { readonly contract: Contract; readonly keeper: Keeper };

/** Input of `openKeeper`. */
type OpenKeeperInput = { readonly log: JobLog };

/** Opens the keeper of one contract, with a limiter of `LIMIT` slots and the fake agent. */
function openKeeper({ log }: OpenKeeperInput): OpenedKeeper {
  const contract = buildContract({ name: 'pay' });
  const runAgent = buildRunAgent(log);
  const limiter = createLimiter({ maxJobs: MAX_JOBS });
  const keepers = createKeepers({ contracts: [contract], emit: ignoreEvent, limiter, model: 'test/model', openTree, root: '/project', runAgent, runIsolated, stateDirectory: '/state' });
  const keeper = keepers.get(contract.name);

  assert.ok(keeper !== undefined);

  return { contract, keeper };
}

/** Input of `runOrderedCheck`. `order` is named in the message through a failing check's output. */
type RunOrderedCheckInput = OpenedKeeper & { readonly order: number };

/** Asks the keeper one check, on a tree that names its order. */
async function runOrderedCheck({ contract, keeper, order }: RunOrderedCheckInput): Promise<void> {
  const clause = contract.clauses[order % 2]?.id ?? '';
  const failure = { clause, exit: 1, findings: [], ms: 1, output: `order ${String(order)}`, result: 'violated', run: ['/bin/false'] } as const;

  const root = String(order);

  await keeper.check({ clauses: [clause], diff: null, failures: [failure], tree: { root } });
}

/** Clause: keepers/many-keepers-run-at-once-bounded-by-one-concurrency-limit (start order and the limit). */
async function checkStartOrder(): Promise<void> {
  const log = new JobLog();
  const opened = openKeeper({ log });
  const asking = Effect.forEach(ORDERS, (order) => Effect.promise(async () => await runOrderedCheck({ ...opened, order })), { concurrency: ASKED });

  await Effect.runPromise(asking);

  const named = log.readMessages().map((message) => /order \d+/v.exec(message)?.at(0) ?? message);
  const expected = ORDERS.map((order) => `order ${String(order)}`);
  const most = log.readMost();

  assert.deepEqual({ most, named }, { most: MAX_JOBS, named: expected });
}

void describe('keeper start order', () => {
  void it('starts agent jobs in the order they were asked for, however long each tree takes to open, within the limit', async () => await checkStartOrder());
});
