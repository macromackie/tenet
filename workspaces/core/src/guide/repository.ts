import type { View } from "../contracts/index.ts";
import type { CheckReport, Sealed } from "../evidence/index.ts";
import type { LastRun, Summary } from "./validate.ts";
import { sorted } from "./dependencies.ts";

function summarizeRun({ run, snapshot, complete, coverage }: CheckReport): LastRun {
  const { requested, unverified, violated } = coverage;
  return { run, snapshot, complete, requested, unverified, violated };
}

function nextAction(head: View, last: LastRun | null): string {
  if (!head.policy.config) return "Preview available standards with tenet sync --dry-run.";
  if (!last) return "Run tenet check --mechanical.";
  if (last.snapshot !== head.snapshot.id) return "The snapshot has changed. Run tenet check.";
  if (last.violated > 0) return `Inspect findings with tenet status --run ${last.run}.`;
  if (!last.complete) return "Resolve unverified obligations and rerun tenet check.";
  return "All requested checks passed.";
}

export function summarize(head: View, last: Sealed | null): Summary {
  const lastRun = last ? summarizeRun(last.report) : null;
  return {
    packs: sorted(head.policy.config?.pack.use ?? []),
    contracts: head.policy.contracts.length,
    last_run: lastRun,
    next_action: nextAction(head, lastRun),
  };
}
