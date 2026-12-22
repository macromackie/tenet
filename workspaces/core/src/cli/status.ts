import { Context, Effect, type Scope } from "effect";
import { DerivedSummaryStore } from "../snapshot/index.ts";
import { health, openProject, placement, trendReport } from "../contracts/index.ts";
import { StatusReport, decode } from "../check/index.ts";
import { standards } from "../tools/index.ts";
import { published } from "./repository.ts";
import { workingTree } from "./working-tree.ts";

export const status = Effect.fn("tenet.cli.status")(function* (root: string, path: string | null) {
  const opened = yield* published(root);
  const store = opened._tag === "Success" ? opened.success : null;
  const withSummaries = <A, E>(effect: Effect.Effect<A, E, Scope.Scope>) =>
    store
      ? effect.pipe(Effect.provideService(DerivedSummaryStore, store.summaries))
      : Effect.updateContext(effect, (ctx: Context.Context<Scope.Scope>) =>
          Context.omit(DerivedSummaryStore)(ctx),
        );
  const project = yield* withSummaries(openProject({ root, base: null, browse: true }, standards));
  const inspectTree = Effect.gen(function* () {
    const tree = yield* withSummaries(workingTree(project, path, store));
    const unavailable = tree.unavailable || opened._tag === "Failure";
    const details = yield* placement.browse({
      view: tree.head,
      path,
      evidence: tree.evidence,
      unavailable,
    });
    return { tree, unavailable, details };
  });
  const [{ tree, unavailable, details }, testTrends] = yield* Effect.all(
    [inspectTree, path ? Effect.succeed(undefined) : withSummaries(trendReport(project))],
    { concurrency: 2 },
  );
  const { head, latest, latestClaims, fresh, rubric } = tree;
  const standardsUsed = head.policy.config?.pack.use ?? [];
  const next = advice({ unavailable, standards: standardsUsed, fresh, latest });
  const scope = path ? health(head.policy, head.snapshot.glob("**/*")) : yield* health(head);
  const report = yield* decode(StatusReport, {
    schema: "tenet.status/3",
    ...(rubric ? { rubric } : {}),
    ...(testTrends ? { testTrends } : {}),
    snapshot: head.snapshot.id,
    latest,
    latestClaims,
    fresh,
    health: scope,
    ...details,
    standards: standardsUsed,
    next,
    exit: 0,
  });
  return { report };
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
