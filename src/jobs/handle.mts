/** The type every job handler has. */
import type { Emit, Job, JobError, Request } from '../protocol/index.mts';

/** What a handler returns when its job ends. The dispatcher turns it into the one `done` event. */
export type JobResult = {
  /** The total model cost of the job, in US dollars. */
  readonly costUsd: number;
  /** Why the job failed. Leave it out when the job succeeded. */
  readonly error?: JobError;
  /** The number of model requests the job made. */
  readonly requests: number;
};

/** Input of a handler. */
export type HandleInput<Name extends Job> = {
  /**
   * Sends one event to the CLI. It validates the event and throws on an invalid one.
   * It refuses `done`, because the dispatcher writes `done` from the handler's result.
   */
  readonly emit: Emit;
  /** Waits until all events emitted so far have been applied to disk by the engine event queue. */
  readonly flushEvents?: () => Promise<void>;
  /** The decoded request of this job. */
  readonly request: Request<Name>;
  /**
   * Aborts when the CLI closes standard input. The handler then cancels its agents, kills its sandboxed commands
   * and returns soon. Whatever it returns, the job ends as `cancelled`.
   */
  readonly signal: AbortSignal;
};

/**
 * Runs one job. It streams events through `emit` and resolves with the job's result.
 * A thrown error or a rejection ends the job with code `internal`.
 */
export type Handle<Name extends Job> = (input: HandleInput<Name>) => Promise<JobResult>;

/** The handler of each job, by job name. */
export type Handlers = { readonly [Name in Job]: Handle<Name> };
