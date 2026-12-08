/** The in-memory record of one running agent job. */
import { Effect, Exit, Option } from 'effect';
import type { AgentFailure, AgentInput } from '../../protocol/index.mts';
import type { AbortExit, ActiveJobInput, AddTurnInput, BindAbortInput, FailInput, ReplaySource } from './types.mts';

/** How many times a job that answers in plain text is told to submit. */
const MAX_NUDGES = 2;

/** How many model requests one job may make before it fails without a submission. */
const MAX_REQUESTS = 40;

/** The stop of a job that was never stopped. */
const STOPPED: AbortExit = Exit.void;

/** What a running job changes as it goes: how to stop it, its stop, its cost, its failure and its counts. */
type JobState = {
  abortJob: Option.Option<BindAbortInput['abortJob']>;
  costUsd: number;
  failure: Option.Option<AgentFailure>;
  nudges: number;
  requests: number;
  stopping: Option.Option<Promise<AbortExit>>;
};

/** One running job: its cost, its failure, its nudges and a way to stop it. */
export class ActiveJob {
  readonly #model: string;
  readonly #replay: ReplaySource | 'live';
  readonly #role: AgentInput['role'];
  readonly #state: JobState = { abortJob: Option.none(), costUsd: 0, failure: Option.none(), nudges: 0, requests: 0, stopping: Option.none() };

  constructor({ model, replay, role }: ActiveJobInput) {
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

  /** Adds the cost of one finished model turn. */
  addTurn({ usd }: AddTurnInput): void {
    this.#state.costUsd += usd;
  }

  /** Counts one request and refuses it once the job has made too many. */
  startRequest(): Option.Option<AgentFailure> {
    this.#state.requests += 1;

    if (this.#state.requests <= MAX_REQUESTS) {
      return Option.none();
    }

    const limit = String(MAX_REQUESTS);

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

  /** The failure recorded for this job, if any. */
  readFailure(): Option.Option<AgentFailure> {
    return this.#state.failure;
  }
}
