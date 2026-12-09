/** The in-memory record of one running agent job. */
import { Effect, Exit, Option } from 'effect';
import type { AgentFailure, AgentInput, AgentUsage } from '../../protocol/index.mts';
import type { AbortExit, ActiveJobInput, AddTurnInput, BindAbortInput, FailInput, ReplaySource } from './types.mts';

/** How many times a job that answers in plain text is told to submit. */
const MAX_NUDGES = 2;

/** Default maximum model requests one job may make before it fails without a submission. */
const MAX_REQUESTS = 40;

/** The stop of a job that was never stopped. */
const STOPPED: AbortExit = Exit.void;

/** What a running job changes as it goes: how to stop it, its stop, its cost, its failure, its usage, and its counts. */
type JobState = {
  abortJob: Option.Option<BindAbortInput['abortJob']>;
  cacheReadTokens: number;
  costUsd: number;
  failure: Option.Option<AgentFailure>;
  inputTokens: number;
  nudges: number;
  outputTokens: number;
  requests: number;
  stopping: Option.Option<Promise<AbortExit>>;
  turns: number;
};

/** One running job: its cost, its failure, its nudges, its token usage, and a way to stop it. */
export class ActiveJob {
  readonly #maxRequests: number;
  readonly #model: string;
  readonly #replay: ReplaySource | 'live';
  readonly #role: AgentInput['role'];
  readonly #state: JobState = {
    abortJob: Option.none(),
    cacheReadTokens: 0,
    costUsd: 0,
    failure: Option.none(),
    inputTokens: 0,
    nudges: 0,
    outputTokens: 0,
    requests: 0,
    stopping: Option.none(),
    turns: 0,
  };

  constructor({ maxRequests = MAX_REQUESTS, model, replay, role }: ActiveJobInput) {
    this.#maxRequests = maxRequests;
    this.#model = model;
    this.#replay = replay;
    this.#role = role;
  }

  /** The model the job runs on. */
  get model(): string {
    return this.#model;
  }

  /** Where the job's turns come from: a recording, or the live model. */
  get replay(): ReplaySource | 'live' {
    return this.#replay;
  }

  /** The role of the job's agent. */
  get role(): AgentInput['role'] {
    return this.#role;
  }

  /** Sets how the job is stopped when it fails. A job that already failed is stopped at once. */
  bindAbort({ abortJob }: BindAbortInput): void {
    this.#state.abortJob = Option.some(abortJob);

    if (Option.isSome(this.#state.failure)) {
      this.#stop();
    }
  }

  /** Records the first failure and stops the job. Later failures keep the first one, and the stop already started. */
  fail({ failure }: FailInput): void {
    if (Option.isSome(this.#state.failure)) {
      return;
    }

    this.#state.failure = Option.some(failure);

    this.#stop();
  }

  /** Waits until the stop of a failed job has left its conversation idle, and fails when that abort failed. */
  async waitStopped(): Promise<void> {
    const stopping = Option.getOrElse(this.#state.stopping, async (): Promise<AbortExit> => await Promise.resolve(STOPPED));
    const exit = await stopping;

    await Effect.runPromise(exit);
  }

  #stop(): void {
    for (const abortJob of Option.toArray(this.#state.abortJob)) {
      const stopping = abortJob();

      this.#state.stopping = Option.some(stopping);
    }
  }

  /** Adds the cost and token usage of one finished model turn. */
  addTurn({ usd, usage }: AddTurnInput): void {
    this.#state.costUsd += usd;
    this.#state.turns += 1;

    if (usage !== undefined) {
      this.#state.cacheReadTokens += usage.cacheReadTokens;
      this.#state.inputTokens += usage.inputTokens;
      this.#state.outputTokens += usage.outputTokens;
    }
  }

  /** Counts one request and refuses it once the job has made too many. */
  startRequest(): Option.Option<AgentFailure> {
    this.#state.requests += 1;

    if (this.#state.requests <= this.#maxRequests) {
      return Option.none();
    }

    const limit = String(this.#maxRequests);

    return Option.some({
      kind: 'no_submission',
      message: `the job made ${limit} model requests without a valid submission`,
    });
  }

  /** Counts one nudge and says whether it may still be sent. */
  canNudge(): boolean {
    this.#state.nudges += 1;

    return this.#state.nudges <= MAX_NUDGES;
  }

  /** The dollars this job spent in this process. */
  readCostUsd(): number {
    return this.#state.costUsd;
  }

  /** The number of finished model turns recorded for this job. */
  readTurns(): number {
    return this.#state.turns;
  }

  /** The accumulated token usage recorded for this job. */
  readUsage(): AgentUsage {
    return {
      cacheReadTokens: this.#state.cacheReadTokens,
      inputTokens: this.#state.inputTokens,
      outputTokens: this.#state.outputTokens,
    };
  }

  /** The failure recorded for this job, if any. */
  readFailure(): Option.Option<AgentFailure> {
    return this.#state.failure;
  }
}
