import { Effect } from "effect";
import { openPreview } from "../contracts/index.ts";
import { applySync, planSync, standards } from "../tools/index.ts";
import { SyncReport, decode } from "../check/index.ts";
export const sync = Effect.fn("tenet.cli.sync")(function* (root: string, dryRun: boolean) {
  const view = yield* openPreview(root, standards);
  const plan = yield* planSync(view, { details: true });
  const blocked = plan.blocking_conflicts.length > 0;
  let outcome: SyncReport["outcome"];
  if (blocked) outcome = "blocked";
  else if (dryRun) outcome = "preview";
  else outcome = yield* applySync(root, plan);

  return yield* decode(SyncReport, {
    ...plan,
    schema: "tenet.sync/3",
    dryRun,
    outcome,
    written: outcome === "updated",
    exit: blocked ? 1 : 0,
  });
});

export function rebindWarnings(report: SyncReport) {
  return report.adoption?.gaps.filter((g) => g.startsWith("Explicit owner rebind required")) ?? [];
}
