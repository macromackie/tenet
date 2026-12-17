import { Effect } from "effect";
import { DerivedSummaryStore } from "../snapshot/index.ts";
import { health, placement, trendReport } from "../contracts/index.ts";
import { StatusReport, decode } from "../check/index.ts";
import { published } from "./repository.ts";
import { workingTree } from "./working-tree.ts";

export const status = Effect.fn("tenet.cli.status")(function* (
  ...[root, path]: [root: string, path: string | null, human: boolean]
) {
  const opened = yield* published(root);
  const store = opened._tag === "Success" ? opened.success : null;
  const work = workingTree(root, path, store);
  const tree = yield* store
    ? work.pipe(Effect.provideService(DerivedSummaryStore, store.summaries))
    : work;
  const { project, head, evidence, latest, latestClaims, fresh, rubric } = tree;
  const unavailable = tree.unavailable || opened._tag === "Failure";
  const details = yield* placement.browse({ view: head, path, evidence, unavailable });
  const standards = head.policy.config?.pack.use ?? [];
  const next = advice({ unavailable, standards, fresh, latest });
  const scope = path ? health(head.policy, head.snapshot.glob("**/*")) : yield* health(head);
  const report = yield* decode(StatusReport, {
    schema: "tenet.status/3",
    ...(rubric ? { rubric } : {}),
    ...(path ? {} : { testTrends: yield* trendReport(project) }),
    snapshot: head.snapshot.id,
    latest,
    latestClaims,
    fresh,
    health: scope,
    ...details,
    standards,
    next,
    exit: 0,
  });
  return { report, generated: undefined };
});

function advice({
  unavailable,
  standards,
  fresh,
  latest,
}: Pick<StatusReport, "standards" | "fresh" | "latest"> & { unavailable: boolean }) {
  const next = [];
  if (unavailable) next.push("Check history unavailable.");
  if (!standards.length) next.push("Preview standards with tenet sync --dry-run.");
  if (!fresh) next.push("Run tenet check to review current changes.");
  else next.push("Inspect the latest result with tenet ask " + latest + ".");
  return next;
}
