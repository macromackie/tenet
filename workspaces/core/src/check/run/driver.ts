import { Clock, Fiber, Cause, Effect, Exit, Latch } from "effect";
import { assessAudit, prepareAudit, replaySource } from "./audit.ts";
import { capture } from "../../snapshot/index.ts";
import { openProject, parseConfig, plan } from "../../contracts/index.ts";
import { ProbeDeadline, ProbeService, standards, withProbeInventory } from "../../tools/index.ts";
import { host } from "../checklist/commands.ts";
import { resolveReply } from "./reply-target.ts";
import { dialogue } from "./recheck.ts";
import { boundDigest, Request, identity, requestDigest } from "../history/identity.ts";
import { Verifier } from "../evidence/verifier.ts";
import {
  Coordinator,
  Progress,
  trackProbes,
  type ProbeItem,
  type ReviewJob,
} from "./coordination.ts";
import { RunStore, probeStore, verifyReceipt } from "../history/run-store.ts";
import { decode, failure, problem, type CheckError } from "../evidence/check-errors.ts";
import { pendingRequiredTargets } from "../checklist/probes.ts";
import { initial } from "../checklist/initial-checklist.ts";
import { dispatch, type Run } from "./dispatch.ts";
import { seed } from "./seed.ts";
import { packet } from "./opening-packet.ts";
import { stage } from "./stage-inputs.ts";
import { finalize } from "./finalize.ts";
import type { Lease } from "../history/sealed-run.ts";
import type { Inputs } from "../history/invalidation.ts";
import { Phases } from "./phases.ts";
import type { CheckReport } from "../history/report-schemas.ts";

function activityOf(
  activity: ReviewJob["initial"]["activity"],
  req: Request,
  lease: Lease,
  coordinator: Run["coordinator"],
) {
  return {
    ...activity,
    comparison: req.base ?? "HEAD",
    deadlineMs: lease.deadlineMs,
    maxUsd: coordinator.maxUsd ?? 0,
    maxTokens: coordinator.maxTokens ?? 0,
  };
}
type Prepared = Inputs &
  Pick<Run, "recheck"> & {
    phases: Phases;
    archive: ReviewJob["previous"];
    audit: Effect.Success<ReturnType<typeof prepareAudit>> | null;
  };
const open = Effect.fn("tenet.check.open")(function* (
  ctx: Prepared,
  req: Request,
  lease: Lease,
  digest: Lease["identity"],
) {
  const store = yield* RunStore,
    coordinator = yield* Coordinator,
    progress = yield* Progress;
  const { project, plan, menu } = ctx;
  const { probes, ...tracking } = yield* trackProbes(ctx.probes);
  ctx.phases.mark("storage");
  const previous =
    !req.fresh && lease.previous
      ? ctx.archive?.report.run === lease.previous
        ? ctx.archive
        : yield* store.read(lease.previous).pipe(Effect.catch(() => Effect.succeed(null)))
      : null;
  const doc = initial(lease.run, lease.identity, plan, menu);
  const job: ReviewJob = {
    lease,
    project,
    plan,
    initial: { ...doc, activity: activityOf(doc.activity, req, lease, coordinator) },
    triggers: ctx.recheck?.triggers,
    probes,
    store,
    progress,
    previous,
    commitProbes: probeCommits(lease, store),
  };
  const session = yield* Effect.acquireRelease(coordinator.open(job), (s) =>
    s.stop().pipe(Effect.ensuring(s.close().pipe(Effect.orDie)), Effect.orDie),
  );
  const run: Run = {
    ...ctx,
    job,
    ...job,
    proofs: new Map(),
    ...tracking,
    session,
    coordinator,
    fresh: req.fresh,
    requestDigest: digest,
  };
  yield* progress.emit(yield* session.snapshot());
  return run;
});
const investigate = Effect.fnUntraced(function* (
  r: Run,
  audit: Prepared["audit"],
  content: string | null,
  replayed: string | null,
) {
  const judging =
    audit && content !== null && !replayed
      ? yield* Effect.forkScoped(assessAudit(r, audit, "finished", null, true))
      : null;
  const end = yield* dispatch(r, content);
  if (!audit) return { end, assessment: undefined };
  if (judging && end === "finished") return { end, assessment: yield* Fiber.join(judging) };
  if (judging) yield* Fiber.interrupt(judging);
  return { end, assessment: yield* assessAudit(r, audit, end, replayed) };
});
const execute = Effect.fn("tenet.check.execute")(function* (
  ctx: Prepared,
  req: Request,
  lease: Lease,
  digest: Lease["identity"],
) {
  const run = yield* open(ctx, req, lease, digest);
  const candidate = { ...run, previous: run.recheck?.escalation ?? (yield* replaySource(run)) };
  const replayed = yield* seed(candidate);
  ctx.phases.mark("storage");
  const r = replayed ? candidate : run;
  const staged = yield* stage(r, req.limits, replayed);
  ctx.phases.mark("finalization");
  const doc = yield* r.session.snapshot();
  yield* r.job.progress.emit(doc);
  const unsettled = doc.claims.some((c) => !c.settled) || pendingRequiredTargets(doc).length > 0;
  const ready =
    doc.phase !== "closed" && unsettled && (yield* Clock.currentTimeMillis) < lease.deadlineMs;
  const input = ready && !replayed ? yield* packet(r) : null;
  ctx.phases.mark("storage");
  return yield* Effect.uninterruptibleMask((restore) =>
    Effect.gen(function* () {
      const work = Effect.scoped(investigate(r, ctx.audit, input?.content ?? null, replayed));
      const result = yield* Effect.exit(restore(work));
      if (Exit.isFailure(result) && !Cause.hasInterrupts(result.cause))
        return yield* Effect.failCause(result.cause);
      const { end, assessment } = Exit.isSuccess(result)
        ? result.value
        : {
            end: "cancelled" as const,
            assessment: ctx.audit
              ? yield* assessAudit(r, ctx.audit, "cancelled", replayed)
              : undefined,
          };
      ctx.phases.endReview();
      return yield* finalize(r, staged, end, replayed, input?.digest ?? null, assessment);
    }),
  );
});
const openTools = Effect.fnUntraced(function* (
  project: Inputs["project"],
  verifier: Verifier,
  { req, source }: Effect.Success<ReturnType<typeof resolveReply>>,
  phases: Phases,
) {
  const store = yield* RunStore;
  const service = yield* ProbeService;
  const receipts = probeStore(store, { bypass: source?.required });
  const generated =
    req.scope === "changed" &&
    project.head.snapshot.manifest.members.some((m) => m.lane === "generated");
  const last = generated ? yield* store.latest() : null;
  const started = yield* Latch.make();
  const warming = service.prewarm?.(project, req.fresh, req.limits, started) ?? Effect.void;
  const opening = Effect.gen(function* () {
    yield* started.await;
    phases.mark("native");
    // Missing proof differs from a first observation. Recheck all generated inputs.
    const head = last
      ? yield* store
          .baseline(last, verifier.trust)
          .pipe(Effect.catch(() => Effect.succeed(project.base.snapshot.manifest)))
      : undefined;
    phases.mark("storage");
    const planning = plan(project, req.scope, head, source?.claims);
    const history =
      last && !req.fresh
        ? store.read(last).pipe(Effect.catch(() => Effect.succeed(null)))
        : Effect.succeed(null);
    const [checklist, archive] = yield* Effect.all([planning, history], { concurrency: 2 });
    phases.mark("analysis");
    const probes = yield* service.open(project, checklist, receipts, req.fresh, req.limits);
    return { checklist, probes, archive };
  });
  const startup = Effect.all([warming.pipe(Effect.ensuring(started.open)), opening], {
    concurrency: 2,
  });
  const [, opened] = yield* withProbeInventory(project, req.fresh, startup);
  return opened;
});

const prepare = Effect.fnUntraced(function* (request: Request, phases: Phases) {
  const { req, source } = yield* resolveReply(request);
  const store = yield* RunStore,
    coordinator = yield* Coordinator;
  const verifier = yield* decode(Verifier, coordinator.verifier);
  const project = yield* openProject(
    { root: req.root, base: req.base, missingBase: "gap", fresh: req.fresh },
    standards,
  ).pipe(
    capture.withGenerated((source) =>
      Effect.map(parseConfig(source), (config) => config.roles?.generated ?? []),
    ),
  );
  phases.mark("analysis");
  const { checklist, probes, archive } = yield* openTools(
    project,
    verifier,
    { req, source },
    phases,
  );
  phases.mark("native");
  const audit = req.scope === "all" ? yield* prepareAudit(project) : null;
  const { menu } = probes;
  const inputs = requestDigest(project, checklist, menu, verifier, req.limits, audit?.digest);
  phases.mark("analysis");
  const recheck = yield* dialogue({ source, inputs, store, revision: project.revision });
  const digest = boundDigest({ inputs, binding: recheck?.binding });
  const ctx: Prepared = {
    project,
    plan: checklist,
    probes,
    menu,
    verifier,
    cache: new Map(),
    policyCache: new Map(),
    phases,
    audit,
    recheck,
    archive,
  };

  return { ctx, digest, store, req };
});

export const driver = Effect.fn("tenet.check.driver")(function* (
  request: Request,
  discoveryStartedMs?: number,
): Effect.fn.Return<CheckReport, CheckError, RunStore | Coordinator | Progress | ProbeService> {
  return yield* Effect.scoped(
    Effect.gen(function* () {
      const startedMs = discoveryStartedMs ?? (yield* Clock.currentTimeMillis);
      const deadlineMs = startedMs + (yield* Coordinator).maxWallMs;
      const req = yield* decode(Request, request);
      yield* (yield* RunStore).beginCheck?.() ?? Effect.void;
      const phases = new Phases((yield* Clock.currentTimeMillis) - startedMs);
      return yield* runCheck(req, startedMs, deadlineMs, phases).pipe(
        Effect.withTracer(phases.trace(yield* Effect.tracer)),
      );
    }).pipe(Effect.mapError(failure)),
  );
});

const runCheck = Effect.fnUntraced(function* (
  request: Request,
  startedMs: number,
  deadlineMs: number,
  phases: Phases,
) {
  const { ctx, digest, store, req } = yield* prepare(request, phases).pipe(
    Effect.provideService(ProbeDeadline, deadlineMs),
  );
  if (ctx.recheck?.stop) return ctx.recheck.stop;
  const id = identity(digest, req.fresh);
  const lease = yield* store.acquire(id, req.fresh, { startedMs, deadlineMs });
  if ("joined" in lease) return lease.joined;
  if (lease.identity !== id) return yield* problem("Wrong lease identity");
  return yield* execute(ctx, req, lease, digest).pipe(
    Effect.provideService(ProbeDeadline, lease.deadlineMs),
  );
});

function probeCommits(lease: Lease, store: ReviewJob["store"]) {
  return Effect.fn("tenet.check.commitProbes")(function* (items: readonly ProbeItem[]) {
    const now = yield* Clock.currentTimeMillis;
    const ops = [];
    const bindings = [];
    for (const { target, settled } of items) {
      const { object, hit } = settled;
      const receipt = yield* verifyReceipt(store, target, object);
      bindings.push({ target, object, hit });
      ops.push(
        host(lease.run, { kind: "probe", target, receipt, hit, object }, now, ["probe", target]),
      );
    }
    yield* store.rememberProbes(bindings);
    return ops;
  });
}
