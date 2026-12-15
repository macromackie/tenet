import { Effect, Struct } from "effect";
import { readError } from "./errors.ts";
import { inspectLegacy, type View } from "../contracts/index.ts";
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

export const migration = Effect.fn("tenet.guide.migration")(function* (head: View) {
  const { value: paths } = yield* head.runtime.run(
    head.snapshot.glob,
    "**/.contracts/**/CONTRACT.md",
  );
  if (paths.length === head.policy.contracts.length) return;
  const { contracts, locks } = yield* inspectLegacy(head, head.runtime);
  if (!contracts.length) return;
  return {
    count: contracts.length,
    locks,
    packCovered: contracts.filter((c) => c.disposition === "pack-covered").length,
    localProduct: contracts.filter((c) => c.disposition === "local-product").length,
    obsolete: contracts.filter((c) => c.disposition === "obsolete").length,
    contracts: contracts.map((contract) => Struct.omit(contract, ["paths", "topology"])),
  };
}, Effect.mapError(readError));

export function summarize(head: View, last: Sealed | null, legacy: Summary["legacy"]): Summary {
  const lastRun = last ? summarizeRun(last.report) : null;
  const summary = {
    packs: sorted(head.policy.config?.pack.use ?? []),
    contracts: head.policy.contracts.length,
    last_run: lastRun,
    next_action: nextAction(head, lastRun),
  };
  if (!legacy) return summary;
  return {
    ...summary,
    legacy,
    next_action: "Review the Tenet 0.x migration with tenet sync --dry-run.",
  };
}
