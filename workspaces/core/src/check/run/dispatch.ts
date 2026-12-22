import type { Phases } from "./phases.ts";
import { pendingRequiredTargets } from "../checklist/probes.ts";
import { Clock, Effect, Stream } from "effect";
import { DerivedSummaryStore, type Digest } from "../../snapshot/index.ts";
import { source, trendReport, type Project, type ChecklistPlan } from "../../contracts/index.ts";
import { gap } from "../checklist/initial-checklist.ts";
import type { RecheckRequest } from "./reply-target.ts";
import { host, type Command } from "../checklist/commands.ts";
import type { Inputs } from "../history/invalidation.ts";
import { type CheckError, failure, problem } from "../evidence/check-errors.ts";
import type { Archive, Lease } from "../history/sealed-run.ts";
import type { Session, CoordinatorShape, ReviewJob, ProbeItem } from "./coordination.ts";
import { type RunStoreShape, AnalysisEngine } from "../history/run-store.ts";
import type { ProofCache } from "../history/reuse.ts";
import type { End } from "../history/report-invariants.ts";
import type { ChecklistDoc } from "../checklist/checklist-document.ts";

export type Run = Inputs & {
  recheck: RecheckRequest | null;
  lease: Lease;
  store: RunStoreShape;
  previous: Archive | null;
  session: Session;
  job: ReviewJob;
  coordinator: CoordinatorShape;
  fresh: boolean;
  requestDigest: Digest;
  joins: () => number;
  arrivals: Stream.Stream<ProbeItem, CheckError>;
  requested: ReadonlySet<Digest>;
  proofs: ProofCache;
  phases: Phases;
};
export const commit = Effect.fn("tenet.check.commit")(function* (run: Run, cmd: Command) {
  const reply = yield* run.session.commit(host(run.lease.run, cmd, yield* Clock.currentTimeMillis));
  if (!reply.ok) return yield* problem(reply.errors.join(", "));
});
export const settle = Effect.fn("tenet.check.settle")(function* (
  run: Run,
  items: readonly ProbeItem[],
) {
  if (!items.length) return;
  const { job, session } = run;
  const ops = yield* job.commitProbes(items);
  const replies = yield* session.commitBatch(ops);
  for (const reply of replies) if (!reply.ok) return yield* problem(reply.errors.join(", "));
});
function failed({ code }: CheckError): End {
  if (code === "budget" || code === "cancelled" || code === "deadline") return code;
  return "failed";
}
const incomplete = Effect.fnUntraced(function* (
  run: Run,
  e: CheckError,
): Effect.fn.Return<End, CheckError> {
  if (!["provider", "turn_limit", "abandoned"].includes(e.code)) return failed(e);
  yield* commit(run, { kind: "gap", gap: gap(null, e.message, e.code), part: null });
  return "finished";
});
const prestart = Effect.fnUntraced(function* (run: Run, doc: ChecklistDoc) {
  const targets = [...pendingRequiredTargets(doc), ...(run.session.resumeTargets ?? [])];
  yield* Effect.forEach(targets, (id) => run.probes.start(id), {
    concurrency: "unbounded",
    discard: true,
  }).pipe(Effect.mapError(failure));
  yield* run.arrivals.pipe(
    Stream.groupedWithin(run.menu.targets.length, 25),
    Stream.runForEach((items) =>
      Effect.gen(function* () {
        const current = yield* run.session.snapshot();
        const committed = new Set(current.settledProbes.map((p) => p.target));
        const pending = items.filter((item) => !committed.has(item.target));
        yield* settle(run, pending);
      }),
    ),
  );
  return yield* Effect.never;
});
const warmLocal = Effect.fn("tenet.check.warmStatus")(function* (run: Run) {
  if (run.fresh || !run.project.analysis) return;
  const store = yield* Effect.serviceOption(DerivedSummaryStore);
  if (store._tag === "None" || !store.value.write) return;
  yield* Effect.yieldNow;
  yield* warmStatus(run.project, run.plan.scope).pipe(Effect.ignore);
});
type Scope = ChecklistPlan["scope"];
export const warmStatus = Effect.fnUntraced(function* (project: Project, scope: Scope) {
  if (scope === "changed" && project.revision.headSha) yield* trendReport.warm(project);
  // One reverse query builds the shared adjacency index for every path.
  const { graph, snapshot } = project.head;
  const file = snapshot.manifest.members.find((m) => m.entry && source.test(m.path));
  if (file) yield* graph.reverse(file.path);
});
export const dispatch = Effect.fn("tenet.check.dispatch")(function* (
  run: Run,
  content: string | null,
) {
  const doc = yield* run.session.snapshot();
  const engine = yield* Effect.serviceOption(AnalysisEngine);
  const review = coordinate(run, content, doc);
  if (engine._tag === "Some") {
    const { project, plan, fresh } = run;
    const openClaims = doc.claims.filter((c) => !c.settled).map((c) => c.id);
    const warm = Effect.gen(function* () {
      if (openClaims.length) yield* engine.value.prewarmClaims({ project, plan, openClaims });
      yield* engine.value.warmStatus({ project, plan, fresh });
    });
    return yield* Effect.scoped(
      Effect.forkScoped(warm, { startImmediately: true }).pipe(Effect.andThen(review)),
    );
  }
  const remaining = run.lease.deadlineMs - (yield* Clock.currentTimeMillis);
  if (remaining <= 0) return yield* review;
  const warm = warmLocal(run).pipe(Effect.timeoutOption(remaining));
  const [end] = yield* Effect.all([review, warm], { concurrency: 2 });
  return end;
});
const coordinate = Effect.fnUntraced(function* (
  run: Run,
  content: string | null,
  doc: ChecklistDoc,
): Effect.fn.Return<End, CheckError> {
  if (doc.phase === "closed" || content === null) return "finished";
  const remaining = run.lease.deadlineMs - (yield* Clock.currentTimeMillis);
  if (remaining <= 0) return "deadline";
  const review = run.session.coordinate(content).pipe(
    Effect.withSpan("tenet.check.coordinate"),
    Effect.as("finished" as const),
    Effect.catch((e) => incomplete(run, e)),
  );
  return yield* Effect.raceFirst(prestart(run, doc), review).pipe(
    Effect.timeoutOrElse({
      duration: remaining,
      orElse: () => Effect.succeed("deadline" as const),
    }),
  );
});
