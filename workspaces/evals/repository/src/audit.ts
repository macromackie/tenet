import type { Actor } from "./access.ts";
import type { Tx } from "./db.ts";

/** Notes who did what to which record. `action` is the kind of record and what happened to it: "loan.booked". */
export async function recordAudit(
  tx: Tx,
  actor: Actor,
  action: string,
  recordId: string,
  detail: Record<string, unknown> = {},
): Promise<void> {
  await tx.query("insert into audit_entries (actor_id, action, record_id, detail) values ($1, $2, $3, $4)", [
    actor.id,
    action,
    recordId,
    detail,
  ]);
}
