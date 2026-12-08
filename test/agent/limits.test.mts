/** Tests of the runtime's limits: no model without a key or a recording, the concurrency limiter, and the settings. */
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { Deferred, Effect, Option } from 'effect';
import { createLimiter, readAgentSettings } from 'tenet/agent';
import { makeTempFolder, runOfflineScenario, TestError } from './support/index.mts';

/** Clause: keepers/only-worker-agent-talks-to-a-model-and-it-reaches-the-provider (no key and no recording). */
async function checkNoModel(): Promise<void> {
  const stateDirectory = await makeTempFolder();
  const scenario = await runOfflineScenario({ jobs: [{}], stateDirectory });
  const [outcome] = scenario.outcomes;

  assert.ok(outcome !== undefined && 'failed' in outcome);
  assert.equal(outcome.failed.kind, 'no_model');
  assert.equal(scenario.requests, 0);
}

/** Clause: keepers/only-worker-agent-talks-to-a-model-and-it-reaches-the-provider (the base URL and the key). */
function checkSettings(): void {
  const env = { OPENROUTER_API_KEY: 'k', OPENROUTER_BASE_URL: 'http://127.0.0.1:9/api/v1', TENET_RECORD: '', TENET_REPLAY: '/r' };
  const settings = readAgentSettings({ env });
  const defaults = readAgentSettings({ env: {} });

  const key = Option.some('k');
  const replay = Option.some('/r');
  const none = Option.none();

  assert.deepEqual(settings, { baseUrl: 'http://127.0.0.1:9/api/v1', key, record: none, replay });
  assert.equal(defaults.baseUrl, 'https://openrouter.ai/api/v1');
}

/** Counts the tasks running at once, and the most seen. */
class RunningCount {
  readonly #state: { most: number; running: number } = { most: 0, running: 0 };

  /** Marks one more task as running. */
  start(): void {
    this.#state.running += 1;
    this.#state.most = Math.max(this.#state.most, this.#state.running);
  }

  /** Marks one task as finished. */
  finish(): void {
    this.#state.running -= 1;
  }

  /** The most tasks that ran at once. */
  readMost(): number {
    return this.#state.most;
  }
}

const TASKS = 6;

const SLOTS = [...Array.from({ length: TASKS }).keys()];

/** Clause: keepers/many-keepers-run-at-once-bounded-by-one-concurrency-limit. */
async function checkLimiterBoundsTasks(): Promise<void> {
  const limiter = createLimiter({ maxJobs: 2 });
  const count = new RunningCount();

  async function runTask(): Promise<void> {
    const pause = Effect.sleep('20 millis');

    count.start();
    await Effect.runPromise(pause);
    count.finish();
  }

  const all = Effect.forEach(SLOTS, () => Effect.promise(async () => await limiter.run({ runTask })), { concurrency: TASKS });

  await Effect.runPromise(all);

  const most = count.readMost();

  assert.equal(most, 2);
}

async function rejectTask(): Promise<never> {
  const failure = new TestError({ message: 'task failed' });

  return await Promise.reject(failure);
}

/** Clause: keepers/many-keepers-run-at-once-bounded-by-one-concurrency-limit (a failed task keeps its error). */
async function checkLimiterKeepsErrors(): Promise<void> {
  const limiter = createLimiter({});
  const running = limiter.run({ runTask: rejectTask });

  await assert.rejects(running, /^TestError: task failed$/v);
}

const OPEN_GATE = Effect.succeed(true as const);

/** Input of `OrderedQueue.run`: the task id and an optional hold gate. */
type OrderedTaskInput = Readonly<{ gate?: Deferred.Deferred<true>; id: number }>;

/** A one-slot limiter paired with the order its tasks started. */
type OrderedQueue = Readonly<{
  finish: (tasks: readonly Promise<void>[]) => Promise<readonly number[]>;
  run: (input: OrderedTaskInput) => Promise<void>;
}>;

/** Creates a one-slot limiter and records the order its tasks start. */
function createOrderedQueue(): OrderedQueue {
  const limiter = createLimiter({ maxJobs: 1 });
  const started: number[] = [];

  async function run({ gate, id }: OrderedTaskInput): Promise<void> {
    async function runTask(): Promise<void> {
      started.push(id);

      if (gate !== undefined) {
        const waiting = Deferred.await(gate);

        await Effect.runPromise(waiting);
      }
    }

    await limiter.run({ runTask });
  }

  async function finish(tasks: readonly Promise<void>[]): Promise<readonly number[]> {
    const running = Effect.forEach(tasks, (task) => Effect.promise(async () => await task), { concurrency: tasks.length });

    await Effect.runPromise(running);

    return started;
  }

  return { finish, run };
}

/** Clause: keepers/many-keepers-run-at-once-bounded-by-one-concurrency-limit (FIFO order without barging). */
async function checkLimiterStartsInOrder(): Promise<void> {
  const queue = createOrderedQueue();
  const gate = Deferred.makeUnsafe<true>();
  const first = queue.run({ gate, id: 1 });
  const queued = [2, 3].map(async (id) => await queue.run({ id }));

  Deferred.doneUnsafe(gate, OPEN_GATE);
  await first;

  const fourth = queue.run({ id: 4 });
  const started = await queue.finish([...queued, fourth]);

  assert.deepEqual(started, [1, 2, 3, 4]);
}

void describe('agent runtime limits', () => {
  void it('fails with no_model and makes no request without a key or a recording', async () => await checkNoModel());
  void it('reads the base URL, key, replay and record folders from the environment', () => {
    checkSettings();
  });
  void it('runs at most its limit of tasks at once', async () => await checkLimiterBoundsTasks());
  void it('starts waiting tasks in call order without letting a later task jump ahead', async () => await checkLimiterStartsInOrder());
  void it('rejects with the task error when a task fails', async () => await checkLimiterKeepsErrors());
});
