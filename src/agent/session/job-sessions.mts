/** The running jobs, by the provider session id of their conversation. */
import { Effect, Option } from 'effect';
import type { AgentFailure } from '../../protocol/index.mts';
import type { ActiveJob } from './active-job.mts';

/** Input of `JobSessions.register`. */
type RegisterInput = { readonly job: ActiveJob; readonly sessionId: string };

/** Input of `JobSessions.find`. */
type FindInput = { readonly sessionId: string };

/** Input of `JobSessions.failAll`. */
type FailAllInput = { readonly failure: AgentFailure };

/** Input of `drop`: the session of a running job, as for `find`. */
type DropInput = FindInput;

/** Finds the job a model request belongs to. A request of no running job is refused. */
export class JobSessions {
  readonly #jobs = new Map<string, ActiveJob>();

  /** Registers a running job. */
  register({ job, sessionId }: RegisterInput): void {
    this.#jobs.set(sessionId, job);
  }

  /** Forgets a job that ended. */
  drop({ sessionId }: DropInput): void {
    this.#jobs.delete(sessionId);
  }

  /** Fails every running job, for example when the runtime closes. */
  failAll({ failure }: FailAllInput): void {
    for (const job of this.#jobs.values()) {
      job.fail({ failure });
    }
  }

  /** Waits until every running job that failed has stopped, and fails when one of their aborts failed. */
  async waitAllStopped(): Promise<void> {
    const jobs = [...this.#jobs.values()];
    const concurrency = Math.max(jobs.length, 1);
    const waiting = Effect.forEach(jobs, (job) => Effect.promise(async () => await job.waitStopped()), { concurrency, discard: true });

    await Effect.runPromise(waiting);
  }

  /** The running job of a session. */
  find({ sessionId }: FindInput): Option.Option<ActiveJob> {
    const job = this.#jobs.get(sessionId);

    return Option.fromNullishOr(job);
  }
}
