import { db, type Tx } from "../db.ts";
import { handlers } from "./handlers.ts";
import type { JobKind } from "./jobs.ts";

export type Job = {
  id: string;
  kind: JobKind;
  payload: never;
  /** How many times it has been started, this time included. */
  attempts: number;
};

const MOST_ATTEMPTS = 5;

// `skip locked` lets several workers share the queue. A job still running after ten minutes lost its worker.
const CLAIM = `
  update jobs set state = 'running', started_at = now(), attempts = attempts + 1
  where id = (
    select id from jobs
    where (state = 'waiting' and run_at <= now())
      or (state = 'running' and started_at < now() - interval '10 minutes')
    order by run_at
    for update skip locked
    limit 1
  )
  returning id, kind, payload, attempts`;

/** Runs the job that has waited longest. Returns false when there is nothing to do. */
export async function runNextJob(): Promise<boolean> {
  const [job] = await db.query<Job>(CLAIM);
  if (!job) return false;
  try {
    await handlers[job.kind](job.payload);
    await db.query("update jobs set state = 'done' where id = $1", [job.id]);
  } catch (error) {
    await recordFailure(db, job, error);
  }
  return true;
}

/** Puts a failed job back to run later, waiting twice as long each time, until it has used up its attempts. */
export async function recordFailure(tx: Tx, job: Job, error: unknown): Promise<void> {
  console.error(`${job.kind} ${job.id} failed on attempt ${job.attempts}`, error);
  if (job.attempts >= MOST_ATTEMPTS) {
    await tx.query("update jobs set state = 'dead', last_error = $2 where id = $1", [job.id, String(error)]);
    return;
  }
  await tx.query(
    `update jobs set state = 'waiting', last_error = $2, run_at = now() + $3 * interval '1 minute'
     where id = $1`,
    [job.id, String(error), 2 ** job.attempts],
  );
}
