/** The state of one run's agents: its budget, its running jobs, its model source and its open conversations. */
import { Option } from 'effect';
import type { AgentInput, AgentOutcome } from '../protocol/index.mts';
import { createSource } from './create-source.mts';
import { type JobKey, JobKeys } from './job-keys.mts';
import type { ModelSource } from './models/index.mts';
import { prepareAgentJob, type StartableJob } from './prepare-agent-job.mts';
import { ActiveJob, Budget, CANCELLED, cancelScope, JobSessions, watchCancel } from './session/index.mts';
import { settleAgentJob } from './settle-agent-job.mts';
import { openStore, runJob, type Store } from './store/index.mts';
import type { AgentRuntimeInput } from './types.mts';

type OpenInput = { readonly input: AgentInput; readonly key: JobKey; readonly signal: Option.Option<AbortSignal>; readonly startable: StartableJob };

/** Input of `AgentRun.#isCancelled`. */
type IsCancelledInput = Pick<OpenInput, 'signal'>;

/** What a job that never started because it was cancelled gives. */
const NOT_STARTED = { costUsd: 0, failed: CANCELLED } as const satisfies AgentOutcome;

/** Runs the jobs of one run. Each conversation key is a folder under the state directory, opened once. */
export class AgentRun {
  readonly #budget: Budget;
  readonly #keys = new JobKeys();
  readonly #runtime: AgentRuntimeInput;
  readonly #sessions = new JobSessions();
  readonly #source: Option.Option<ModelSource>;
  readonly #stores = new Map<string, Promise<Store>>();
  readonly #state = { isClosed: false };

  constructor(runtime: AgentRuntimeInput) {
    this.#runtime = runtime;
    this.#budget = new Budget({ limitUsd: runtime.budgetUsd, onCost: runtime.onCost });
    this.#source = createSource({ ...runtime, budget: this.#budget, sessions: this.#sessions });
  }

  /** The run's budget. */
  get budget(): Budget {
    return this.#budget;
  }

  /** Runs one job to its outcome. A job asked for after the close or inside a cancelled scope ends `cancelled`. */
  async runAgent(input: AgentInput): Promise<AgentOutcome> {
    // The key is claimed before the first await, so identical requests are numbered in the order they were made.
    const key = this.#keys.claim({ input });
    const found = cancelScope.getStore();
    const signal = Option.fromUndefinedOr(found);

    if (this.#isCancelled({ signal })) {
      return NOT_STARTED;
    }

    const startable = await prepareAgentJob({ budget: this.#budget, input, key, replay: this.#runtime.replay, source: this.#source });

    if ('failure' in startable) {
      return { costUsd: 0, failed: startable.failure };
    }

    return await this.#start({ input, key, signal, startable });
  }

  /**
   * Stops the running jobs as `cancelled`, waits until their conversations are idle, and then closes every
   * conversation, so no abort runs on a closed store.
   */
  async close(): Promise<void> {
    this.#state.isClosed = true;

    this.#sessions.failAll({ failure: { kind: 'cancelled', message: 'the agent runtime closed' } });
    await this.#sessions.waitAllStopped();

    for (const opening of this.#stores.values()) {
      // oxlint-disable-next-line no-await-in-loop -- Each folder closes before the next, so a close failure names one folder.
      const store = await opening;

      // oxlint-disable-next-line no-await-in-loop -- Each folder closes before the next, so a close failure names one folder.
      await store.close();
    }
  }

  #isCancelled({ signal }: IsCancelledInput): boolean {
    return this.#state.isClosed || Option.exists(signal, (found) => found.aborted);
  }

  /** Runs the job in its fork. An abort of its scope while it runs fails it as `cancelled`, which stops it. */
  async #start(start: OpenInput): Promise<AgentOutcome> {
    const { input, key, signal, startable } = start;
    const store = await this.#open(start);

    const job = new ActiveJob({
      ...(input.maxRequests !== undefined && { maxRequests: input.maxRequests }),
      model: input.model,
      replay: startable.replay,
      role: input.role,
    });

    const fork = `${this.#runtime.run}/${input.job}/${key.digest}/${String(key.ordinal)}`;
    const unwatch = watchCancel({ job, signal });

    try {
      const transcript = await runJob({ input, job, key: fork, ref: startable.ref, sessions: this.#sessions, store });

      return await settleAgentJob({ input, job, key, record: this.#runtime.record, transcript });
    } finally {
      unwatch();
    }
  }

  async #open({ input, startable }: OpenInput): Promise<Store> {
    const { conversation } = input;
    const { run, stateDirectory } = this.#runtime;
    const opening = this.#stores.get(conversation) ?? openStore({ conversation, models: startable.source.models, run, stateDirectory });

    this.#stores.set(conversation, opening);

    return await opening;
  }
}
