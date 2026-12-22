import { Effect, Layer } from "effect";
import {
  Coordinator,
  decode,
  type Delivery,
  type Batch,
  type ReviewJob,
  type Session,
} from "../../check/index.ts";
import {
  ReviewProviderService,
  ReviewOptions,
  type ReviewProvider,
} from "../provider/review-options.ts";
import { agents } from "./prompt.ts";
import { verifier } from "./instructions.ts";
import { settings, open, close } from "../journal/harness.ts";
import { snapshot, seed, commit, commitBatch, watchChecklist } from "../journal/pi-document.ts";
import { access } from "../provider/guard-stream.ts";
import { reviewTelemetry } from "../provider/telemetry.ts";
import { redact } from "../journal/review-errors.ts";
import { opening } from "../journal/handles.ts";
import { execute, stop } from "./execute.ts";
import { sessionLinks } from "../history/load-archive.ts";
import { Budget } from "../provider/budget.ts";
import { preflight, restore } from "./recovery.ts";
import { endpoint } from "../provider/model-catalog.ts";
import { assess } from "./run-judgments.ts";

type DurableSession = Session & Required<Pick<Session, "commitBatch" | "resumeTargets">>;

function recordDeliveries(
  run: Effect.Success<ReturnType<typeof reviewTelemetry>>,
  pages: readonly Delivery[],
) {
  return Effect.sync(() => {
    for (const page of pages) {
      if (page.producer === "read_tool_result") run.delivery("retrievals");
      else if (page.handle) run.delivery("spills");
    }
  });
}

function workerTimes(requests: Budget["timings"]) {
  const times = new Map<number, { start: number; end: number; turns: number }>();
  for (const { role, conversation, startedMs, endedMs } of requests) {
    if (role === "coordinator" || conversation === null || endedMs === null) continue;
    const time = times.getOrInsertComputed(conversation, () => ({
      start: startedMs,
      end: startedMs,
      turns: 0,
    }));
    time.start = Math.min(time.start, startedMs);
    time.end = Math.max(time.end, endedMs);
    time.turns++;
  }
  return times;
}

function workerLabel(batch: Batch, job: ReviewJob) {
  const claim = job.plan.claims.find((c) => c.id === batch.parts[0]?.claim);
  return claim?.clause.split("#").at(-1) || "worker";
}

function workerHealth(batches: readonly Batch[], requests: Budget["timings"], job: ReviewJob) {
  if (!batches.length) return {};
  let retries = 0;
  const byConversation = workerTimes(requests);
  let slowest;
  for (const batch of batches) {
    if (batch.status === "expired") retries++;
    const time = byConversation.get(batch.conversation);
    if (!time) continue;
    const elapsedMs = time.end - time.start;
    if (!slowest || elapsedMs > slowest.elapsedMs)
      slowest = { batch, elapsedMs, turns: time.turns };
  }
  const health = retries ? { workerRetries: retries } : {};
  if (!slowest) return health;
  const { batch, elapsedMs, turns } = slowest;
  const label = workerLabel(batch, job);
  return { ...health, slowestWorker: { batch: batch.id, label, elapsedMs, turns } };
}

function observe(
  run: Effect.Success<ReturnType<typeof reviewTelemetry>>,
  budget: Budget,
  job: ReviewJob,
) {
  let batches: readonly Batch[] = [];
  return {
    snapshot: () =>
      snapshot(budget.h, job).pipe(
        Effect.map((doc) => {
          if (doc.phase === "closed") batches = doc.batches;
          return doc;
        }),
      ),
    timings: () => budget.timings,
    diagnostics: () => ({
      ...run.diagnostics(),
      ...budget.counts,
      ...workerHealth(batches, budget.timings, job),
      ...budget.diagnostics.report(budget.limits),
    }),
    commit: (op: Parameters<Session["commit"]>[0]) => {
      if (op.command.kind === "close" && op.command.end === "deadline")
        budget.diagnostics.deadline();
      return commit(budget.h, job, op);
    },
  };
}
const session = Effect.fn("tenet.review.session")(function* (
  job: ReviewJob,
  raw: ReviewOptions,
  source: ReviewProvider,
) {
  const options = yield* decode(ReviewOptions, raw);
  const run = yield* reviewTelemetry(job.lease.resumed);
  const { onReportRejected } = run;
  const { registry, ...models } = yield* agents({ job, options, onReportRejected });
  access(models.models).onLength = run.onLength;
  const { directory, resumed, deadlineMs } = job.lease;
  if (resumed) yield* preflight(job);
  const h = yield* open(directory, {
    models: models.models,
    registry,
    settings,
    telemetry: run.telemetry,
  });
  const init = Effect.gen(function* () {
    const resumeTargets = yield* seed(h, job);
    const budget = new Budget(options.limits, deadlineMs, h, job);
    yield* budget.restore();
    if (resumed) yield* restore({ h, assignments: models.assignments });
    const unwatch = yield* watchChecklist(h, job);
    const runtime = { ...models, h, options, source, budget };
    const drain = yield* Effect.cached(stop({ h, budget }));
    const finish = yield* Effect.cached(
      drain.pipe(
        Effect.onExit(() => unwatch.pipe(Effect.flatMap((pages) => recordDeliveries(run, pages)))),
        Effect.flatMap(({ rows }) => sessionLinks(h, job, rows)),
        Effect.ensuring(close(h).pipe(Effect.orDie)),
      ),
    );
    return {
      resumeTargets,
      ...observe(run, budget, job),
      commitBatch: (ops) => commitBatch(h, job, ops),
      opening: (doc) => opening(job, doc),
      coordinate: (content) => budget.coordinate(execute({ runtime, job, content })),
      assess: (tasks, concurrent) =>
        budget
          .whenReady(tasks.length, concurrent)
          .pipe(Effect.andThen(assess(runtime, job, tasks))),
      stop: () => drain.pipe(Effect.map(({ spend }) => spend)),
      close: () => finish,
    } satisfies DurableSession;
  });
  return yield* init.pipe(Effect.onError(() => close(h).pipe(Effect.orDie)));
});
export function reviewLayer(options: ReviewOptions) {
  return Layer.effect(
    Coordinator,
    Effect.gen(function* () {
      const source = yield* ReviewProviderService;
      const provider = {
        ...source,
        endpoint: source.endpoint ?? process.env.OPENROUTER_BASE_URL ?? "",
      };
      const { limits } = options;
      return {
        verifier: verifier({
          options,
          custom: !!provider.stream,
          endpoint: endpoint(provider.endpoint),
        }),
        maxWallMs: limits.maxWallMs,
        maxUsd: limits.maxUsd,
        maxTokens: limits.maxTokens,
        sanitize: redact,
        count: (s: string) => Buffer.byteLength(s),
        open: (job: ReviewJob) => session(job, options, provider),
      };
    }),
  );
}
