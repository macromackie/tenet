import { Effect, Layer, Latch, Option, Schema, Semaphore } from "effect";
import { openProject, semanticStandard, Tool, type Project } from "../contracts/index.ts";
import { prewarmRelations, standardEvidence, warmStatus } from "../check/index.ts";
import { SandboxLive } from "../sandbox/index.ts";
import { DerivedSummaryStore, hashBytes, type Digest } from "../snapshot/index.ts";
import { analysisSummaries } from "../storage/index.ts";
import {
  EmbeddedExecution,
  ProbeDeadline,
  ProbeLive,
  ProbeService,
  standards,
  type ProbeStore,
  type ProbeState,
} from "../tools/index.ts";
import {
  batches,
  mailbox,
  send,
  frozen,
  unavailable,
  type Init,
  type Job,
  type Request,
} from "./analysis-protocol.ts";

type Settled = Extract<ProbeState, { state: "settled" }>;
const external = new Set<string>([...Tool.literals, "declared"]);

const openProbes = Effect.fnUntraced(function* (project: Project, init: Init) {
  const objects = new Map<Digest, Uint8Array>();
  const prerequisites = new Map<Digest, Settled>();
  const store: ProbeStore = {
    get: () => Effect.succeed(null),
    remember: () => Effect.void,
    put: (data) =>
      Effect.sync(() => {
        const object = hashBytes(data);
        objects.set(object, data);
        return object;
      }),
  };
  const service = yield* ProbeService;
  const probes = yield* service
    .open(project, init.plan, store, init.fresh, init.limits, { embeddedOnly: true })
    .pipe(Effect.provideService(EmbeddedExecution, { prerequisites }));
  const embedded = new Set(
    probes.menu.targets.filter((t) => !external.has(t.tool)).map((t) => t.id),
  );
  return Effect.fnUntraced(function* ({ target, prior }: Extract<Job, { type: "runProbe" }>) {
    if (!embedded.has(target)) return yield* unavailable();
    prerequisites.clear();
    for (const item of prior) {
      if (item.state !== "settled") return yield* unavailable();
      prerequisites.set(item.receipt.key, item);
    }
    const result = yield* probes.await(target);
    const data = objects.get(result.object);
    if (!data) return yield* unavailable();
    objects.delete(result.object);
    return data;
  });
});

const evidence = Effect.fnUntraced(function* (
  project: Project,
  plan: Init["plan"],
  idle: Latch.Latch,
) {
  const entries = [];
  for (const claim of plan.claims) {
    if (!semanticStandard(claim)) continue;
    yield* idle.await;
    const side = claim.cell.startsWith("base/") ? "base" : "head";
    const summary = yield* standardEvidence(project, claim, side);
    if (summary) entries.push({ claim: claim.id, summary });
  }
  return entries;
});

// Graph lookups and automation indexes are memoized by graph and policy
// object identity. Keep revision context on the head even on a clean tree.
function shareAnalysis(project: Project): Project {
  const { head, base } = project;
  if (head.snapshot.id !== base.snapshot.id || head.policy.digest !== base.policy.digest)
    return project;
  return {
    ...project,
    head: { ...head, snapshot: base.snapshot, graph: base.graph, policy: base.policy },
  };
}

function summariesForSession() {
  let pending = batches();
  const emit = (key: Digest, data: Buffer) => pending.emit(key, data);
  const flush = Effect.fnUntraced(function* (id: number) {
    const ready = pending;
    pending = batches();
    return yield* ready.flush(id);
  });
  return { emit, flush };
}

const initialize = Effect.fnUntraced(function* (
  init: Init,
  batch: ReturnType<typeof summariesForSession>,
) {
  const { root, base, fresh } = init;
  const summaries = fresh ? undefined : yield* analysisSummaries(root, batch.emit);
  const load = openProject({ root, base, fresh, missingBase: "gap" }, standards);
  const opened = yield* summaries
    ? Effect.provideService(load, DerivedSummaryStore, summaries)
    : load;
  const actual = frozen(opened);
  if (
    actual.expectedHeadId !== init.expectedHeadId ||
    actual.expectedBaseId !== init.expectedBaseId ||
    actual.revision !== init.revision
  )
    return yield* unavailable();
  const project = shareAnalysis(opened);
  const open = openProbes(project, init).pipe(
    Effect.provideService(ProbeDeadline, init.deadlineMs),
  );
  const probe = yield* summaries
    ? Effect.provideService(open, DerivedSummaryStore, summaries)
    : open;
  const idle = yield* Latch.make(true);
  const summariesForReview = yield* Effect.cached(evidence(project, init.plan, idle));
  return { project, probe, init, batch, summariesForReview, idle };
});
type Session = Effect.Success<ReturnType<typeof initialize>>;

const execute = Effect.fnUntraced(function* (session: Session, { id, job }: Request) {
  const { batch, init } = session;
  if (job.type === "init") return yield* unavailable();
  if (job.type === "standardEvidence") {
    const entries = yield* session.summariesForReview;
    const summaryCount = yield* batch.flush(id);
    return yield* send({ type: job.type, id, plan: init.plan.id, entries, summaryCount });
  }
  if (job.type === "runProbe") {
    const receiptBytes = yield* session.probe(job);
    const summaryCount = yield* batch.flush(id);
    return yield* send({ type: "probeResult", id, receiptBytes, summaryCount });
  }
  let summaryCount = 0;
  if (!init.fresh && job.type === "prewarmClaims") {
    const flush = Effect.fnUntraced(function* () {
      summaryCount += yield* batch.flush(id);
      yield* Effect.yieldNow;
      yield* session.idle.await;
    });
    yield* prewarmRelations(
      { project: session.project, plan: init.plan, openClaims: job.openClaims },
      flush(),
    );
  }
  if (!init.fresh && job.type === "warmStatus" && !job.fresh)
    yield* warmStatus(session.project, init.plan.scope);
  summaryCount += yield* batch.flush(id);
  return yield* send({ type: "complete", id, summaryCount });
});

// The mailbox tracks cancellation for the current request only. A paused
// background request can outlive several subsequent foreground requests.
function backgroundCancellations() {
  const pending = new Map<number, Latch.Latch>();
  const cancel = Schema.decodeUnknownOption(
    Schema.Struct({ type: Schema.Literal("cancel"), id: Schema.Natural }),
  );
  function receive(raw: unknown) {
    const message = cancel(raw);
    if (Option.isSome(message)) pending.get(message.value.id)?.openUnsafe();
  }
  process.on("message", receive);
  return { pending, close: () => process.off("message", receive) };
}

const serve = Effect.fnUntraced(function* ({ next }: ReturnType<typeof mailbox>) {
  const first = yield* next;
  if (!first || first.request.job.type !== "init") return;
  const { id, job } = first.request;
  const batch = summariesForSession();
  const session = yield* initialize(job, batch);
  yield* send({ type: "ready", pid: process.pid, id, summaryCount: yield* batch.flush(id) });
  const background = yield* Semaphore.make(1);
  const cancellations = yield* Effect.acquireRelease(Effect.sync(backgroundCancellations), (c) =>
    Effect.sync(c.close),
  );
  while (true) {
    const item = yield* next;
    if (!item) continue;
    const { request, cancelled } = item;
    const task = execute(session, request).pipe(
      Effect.provideService(ProbeDeadline, job.deadlineMs),
      Effect.catchCause(() => send({ type: "failure", id: request.id })),
    );
    if (request.job.type === "runProbe") {
      yield* session.idle.close;
      yield* Effect.raceFirst(task, cancelled).pipe(Effect.ensuring(session.idle.open));
      continue;
    }
    const stop = yield* Latch.make();
    cancellations.pending.set(request.id, stop);
    const work = Effect.andThen(session.idle.await, task).pipe(background.withPermits(1));
    yield* Effect.raceFirst(work, stop.await).pipe(
      Effect.ensuring(Effect.sync(() => cancellations.pending.delete(request.id))),
      Effect.forkScoped,
    );
  }
});

export const runAnalysisWorker = Effect.fn("tenet.analysis.worker")(
  function* () {
    const forbidden = [
      "OPENROUTER_API_KEY",
      "GH_TOKEN",
      "GITHUB_TOKEN",
      "TENET_PUBLIC_RELEASE_TOKEN",
    ];
    if (forbidden.some((name) => process.env[name] !== undefined)) return yield* unavailable();
    const box = yield* Effect.acquireRelease(Effect.sync(mailbox), (box) => Effect.sync(box.close));
    yield* Effect.raceFirst(serve(box), box.stopped);
  },
  Effect.provide(ProbeLive.pipe(Layer.provide(SandboxLive))),
  Effect.scoped,
);
