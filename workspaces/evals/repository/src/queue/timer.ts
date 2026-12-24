import { transaction } from "../db.ts";
import { enqueue } from "./jobs.ts";

/** Puts a job on the queue for every row of `schedules` that has come due. */
export async function runSchedules(): Promise<void> {
  await transaction(async (tx) => {
    const due = await tx.query<{ kind: "loans.remind" | "photos.sweep" }>(
      "update schedules set next_run_at = next_run_at + every where next_run_at <= now() returning kind",
    );
    for (const { kind } of due) await enqueue(tx, kind, null);
  });
}
