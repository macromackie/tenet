import { Context, Effect, type Scope } from "effect";
import { DerivedSummaryStore } from "../snapshot/index.ts";
import { health, openProject, placement, trendReport } from "../contracts/index.ts";
import { StatusReport, decode } from "../check/index.ts";
import type { StatusHistory } from "../storage/index.ts";
import { standards } from "../tools/index.ts";
import { published } from "./repository.ts";
import { workingTree } from "./working-tree.ts";

export const status = Effect.fn("tenet.cli.status")(function* (root: string, path: string | null) {
  const opened = yield* published(root);
  const store = opened._tag === "Success" ? opened.success : null;
  const task = inspect(root, path, store, opened._tag === "Failure");
  const readOnly = store
    ? Effect.provideService(task, DerivedSummaryStore, store.summaries)
    : Effect.updateContext(task, (ctx: Context.Context<Scope.Scope>) =>
        Context.omit(DerivedSummaryStore)(ctx),
      );
  const { tree, testTrends, scope, details, unavailable, head } = yield* readOnly;
  const { latest, latestClaims, fresh, rubric } = tree;
  const standardsUsed = head.policy.config?.pack.use ?? [];
  const next = advice({ unavailable, standards: standardsUsed, fresh, latest });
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

const inspect = Effect.fnUntraced(function* (
  root: string,
  path: string | null,
  store: StatusHistory | null,
  unavailableIndex: boolean,
) {
  const project = yield* openProject({ root, base: null, browse: true }, standards);
  const { head } = project;
  const browse = { view: head, path, evidence: [], unavailable: unavailableIndex };
  const { tree, testTrends, inventory, scope } = yield* Effect.all(
    {
      testTrends: path ? Effect.succeed(undefined) : trendReport(project),
      scope: path
        ? Effect.sync(() => health(head.policy, head.snapshot.glob("**/*")))
        : health(head),
      inventory: path ? Effect.succeed(null) : Effect.result(placement.browse(browse)),
      tree: workingTree(project, path, store),
    },
    { concurrency: 4 },
  );
  const { evidence } = tree;
  const unavailable = tree.unavailable || unavailableIndex;
  // A path guide or a change in example visibility needs the verified history.
  const details =
    inventory && !evidence.length && !tree.unavailable
      ? yield* Effect.fromResult(inventory)
      : yield* placement.browse({ view: head, path, evidence, unavailable });
  return { tree, testTrends, scope, details, unavailable, head };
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
