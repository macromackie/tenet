import type { Tx } from "../db.ts";
import type { Message } from "../mail/send.ts";

/** Every kind of job, and what it needs to know. `handlers.ts` says what each one does. */
export type Jobs = {
  "cards.charge": { chargeId: string };
  "cards.refund": { chargeId: string };
  "loans.remind": null;
  "mail.send": Message;
  "photos.sweep": null;
};

export type JobKind = keyof Jobs;

/** Adds a job to the queue. It runs once `tx` commits, and not at all if `tx` is rolled back. */
export async function enqueue<Kind extends JobKind>(tx: Tx, kind: Kind, payload: Jobs[Kind]): Promise<void> {
  await tx.query("insert into jobs (kind, payload) values ($1, $2)", [kind, payload]);
}
