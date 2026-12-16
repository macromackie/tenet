import { Effect, Layer, Schema } from "effect";
import { ROOT_CONVERSATION_ID, type Harness, type Cursor } from "@earendil-works/pi-durable";
import {
  Coordinator,
  problem,
  decode,
  type Delivery,
  type ReviewJob,
  type Session,
} from "../check/index.ts";
import { fingerprint } from "../snapshot/index.ts";
import { ReviewProviderService, ReviewOptions, type ReviewProvider } from "./provider.ts";
import { agents, skillDigest, toolDigest } from "./prompt.ts";
import { engineDigest } from "./boundary.ts" with { type: "macro" };
import { ctx, settings, open, close, inspect } from "./harness.ts";
import { document, snapshot, seed, commit, watchChecklist, matches } from "./document.ts";
import { reviewTelemetry } from "./telemetry.ts";
import { limits as sandbox } from "./sandbox.ts";
import { CODEMODE_MODULE_VERSION } from "@earendil-works/pi-durable/codemode";
import { catalog } from "./models.ts";
import { opening } from "./handles.ts";
import { execute } from "./execute.ts";
import { scanArchive } from "./archive.ts";
import { ledger, validLedger } from "./ledger.ts";
import { Budget } from "./budget.ts";
import { readdirSync } from "node:fs";
import { durable, unavailable } from "./errors.ts";
import type { Assignments } from "./tracing.ts";
import { Binding } from "./archive-links.ts";
import { assess } from "./rubric.ts";

const restore = Effect.fnUntraced(function* (h: Harness, assignments: Assignments) {
  const doc = yield* snapshot(h);
  const saved = yield* durable(() => h.snapshot(document, ctx));
  const judges = Object.values(saved?.calls ?? {}).filter(Schema.is(Binding));
  let cursor: Cursor | undefined;
  do {
    const page = yield* durable(() =>
      h.commit((tx) => tx.scanConversations({ order: "ascending" }, 100, cursor), ctx),
    );
    for (const record of page.items) {
      const b = doc.batches.find((x) => x.conversation === record.id);
      const judge = judges.find((j) => j.conversation === record.id);
      if (!b && !judge && record.id !== ROOT_CONVERSATION_ID) continue;
      const assignment = judge
        ? { role: "rubric" as const, id: judge.rubric }
        : b
          ? { role: b.role, id: String(b.task) }
          : { role: "coordinator" as const, id: "root" };
      yield* durable(() =>
        h.commit((tx) => Effect.runPromise(assignments.bind(tx, record.id, assignment)), ctx),
      );
    }
    cursor = page.next;
  } while (cursor !== undefined);
});
const stop = Effect.fn("tenet.review.stop")(function* (h: Harness, budget: Budget) {
  budget.stopped = true;
  const status = yield* durable(() => h.inspect(ctx));
  if (status.submissions.length || status.tasks.length) {
    const root = yield* durable(() => h.conversation(ROOT_CONVERSATION_ID, ctx));
    if (root) yield* durable(() => root.abort(ctx, { background: true }));
    yield* durable(() => h.waitForIdle(ctx));
  }
  yield* budget.drain();
  if (budget.failure?.code === "journal") return yield* budget.failure;
  budget.counts = yield* budget.reconcile();
  const spend = yield* budget.spend(yield* durable(() => h.usage(ctx)));
  yield* Effect.annotateCurrentSpan({ cost_usd: spend.usd, tokens: spend.tokens });
  return spend;
});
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
const session = Effect.fn("tenet.review.session")(function* (
  job: ReviewJob,
  raw: ReviewOptions,
  source: ReviewProvider,
) {
  const options = yield* decode(ReviewOptions, raw);
  const models = catalog();
  const { agent, registry, task } = yield* agents(job, options, models);
  const run = yield* reviewTelemetry(job.lease.resumed);
  const { directory, resumed, deadlineMs } = job.lease;
  if (resumed) yield* preflight(job);
  const h = yield* open(directory, {
    models: models.models,
    registry,
    settings,
    telemetry: run.telemetry,
  });
  const init = Effect.gen(function* () {
    yield* seed(h, job);
    const budget = new Budget(options.limits, deadlineMs, h, job);
    yield* budget.restore();
    if (resumed) yield* restore(h, models.assignments);
    const unwatch = yield* watchChecklist(h, job);
    const runtime = { ...models, h, agent, task, options, source, budget };
    const drain = yield* Effect.cached(stop(h, budget));
    const finish = yield* Effect.cached(
      unwatch.pipe(
        Effect.tap((pages) => recordDeliveries(run, pages)),
        Effect.ensuring(close(h).pipe(Effect.orDie)),
        Effect.andThen(scanArchive(directory)),
      ),
    );
    return {
      diagnostics: () => ({ ...run.diagnostics(), ...budget.counts }),
      snapshot: () => snapshot(h),
      commit: (op) => commit(h, job, op),
      opening: (doc) => opening(job, doc),
      coordinate: (content) => execute(runtime, job, content),
      assess: (tasks) => assess(runtime, job, tasks),
      stop: () => drain,
      close: () => finish,
    } satisfies Session;
  });
  return yield* init.pipe(Effect.onError(() => close(h).pipe(Effect.orDie)));
});
const engine = fingerprint([
  "review/3",
  "pi-durable/1.10.0",
  CODEMODE_MODULE_VERSION,
  sandbox,
  engineDigest(),
]);
export function reviewLayer(options: ReviewOptions) {
  return Layer.effect(
    Coordinator,
    Effect.gen(function* () {
      const provider = yield* ReviewProviderService;
      const { coordinator, standard, fast, challenger, trust, limits, authorized } = options;
      const verifier = {
        engine,
        skills: skillDigest,
        tools: toolDigest,
        trust,
        coordinator,
        fast,
        standard,
        challenger,
        settings: fingerprint([settings, limits, authorized, !!provider.stream]),
      };
      return {
        authorized,
        verifier,
        maxWallMs: limits.maxWallMs,
        maxUsd: limits.maxUsd,
        maxTokens: limits.maxTokens,
        count: (s: string) => Buffer.byteLength(s),
        open: (job: ReviewJob) => session(job, options, provider),
      };
    }),
  );
}

const preflight = Effect.fnUntraced(function* (job: ReviewJob) {
  const dir = job.lease.directory;
  const empty = yield* Effect.try({ try: () => readdirSync(dir).length === 0, catch: unavailable });
  if (empty) return;
  const saved = yield* inspect(dir, (h) =>
    Effect.gen(function* () {
      const doc = yield* durable(() => h.snapshot(document, ctx));
      const book = yield* durable(() => h.snapshot(ledger, ctx));
      if (book && !validLedger(book, job.lease.deadlineMs))
        return yield* problem("Incompatible budget ledger");
      if (doc?.linkVersion !== 3) return yield* problem("Incompatible abandoned session");
      return yield* snapshot(h);
    }),
  );
  if (!matches(job, saved)) return yield* problem("Abandoned session identity mismatch");
});
