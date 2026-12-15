import { Effect } from "effect";
import { readError } from "./errors.ts";
import { health, migrationSummary, inspectLegacy, type View } from "../contracts/index.ts";
import type { CheckReport, Sealed } from "../evidence/index.ts";
import type { LastRun } from "./validate.ts";
import { sorted } from "./dependencies.ts";

function summarizeRun({ run, snapshot, complete, coverage }: CheckReport): LastRun {
  const { requested, unverified, violated } = coverage;
  return { run, snapshot, complete, requested, unverified, violated };
}

function nextAction(head: View, last: LastRun | null): string {
  if (head.policy.legacy_config) return "Review the Tenet 0.x migration with tenet sync --dry-run.";
  if (!head.policy.config) return "Preview available standards with tenet sync --dry-run.";
  if (!last) return "Run tenet check --mechanical.";
  if (last.snapshot !== head.snapshot.id) return "The snapshot has changed. Run tenet check.";
  if (last.violated > 0) return `Inspect findings with tenet status --run ${last.run}.`;
  if (!last.complete) return "Resolve unverified obligations and rerun tenet check.";
  return "All requested checks passed.";
}

export const migration = Effect.fn("tenet.guide.migration")(function* (head: View) {
  const { value: paths } = yield* head.runtime.run(
    head.snapshot.glob,
    "**/.contracts/**/CONTRACT.md",
  );
  if (paths.length === head.policy.contracts.length) return;
  return migrationSummary(yield* inspectLegacy(head, head.runtime));
}, Effect.mapError(readError));

export const summarize = Effect.fn("tenet.guide.summarize")(function* (
  head: View,
  last: Sealed | null,
) {
  const legacy = yield* migration(head);
  const paths = (yield* head.runtime
    .run(head.snapshot.glob, "**/*")
    .pipe(Effect.mapError(readError))).value;
  const lastRun = last ? summarizeRun(last.report) : null;
  const freshness = !lastRun
    ? "unknown"
    : lastRun.snapshot === head.snapshot.id
      ? "current"
      : "changed";
  const summary = {
    freshness,
    health: health(head.policy, paths),
    packs: sorted(head.policy.config?.pack.use ?? []),
    contracts: head.policy.contracts.length,
    last_run: lastRun,
    next_action: nextAction(head, lastRun),
  } as const;
  if (!legacy) return summary;
  return {
    ...summary,
    legacy,
    next_action: "Review the Tenet 0.x migration with tenet sync --dry-run.",
  };
});
