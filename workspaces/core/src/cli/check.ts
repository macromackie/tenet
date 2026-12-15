import { Deferred, Effect, Layer } from "effect";
import { compile, openProject, type Inventory, type Project } from "../contracts/index.ts";
import { seal, type End, type Sealed, type ObligationAssessment } from "../evidence/index.ts";
import * as mechanical from "../mechanical/index.ts";
import * as review from "../review/index.ts";
import { analyzers, standards } from "../packs/index.ts";
import { storageLayer, StorageService } from "../storage/index.ts";
import type { Action, Services } from "./definitions.ts";
import { CliIO } from "./io.ts";
import { commandSpan, observeRun } from "./observability.ts";
import { liveProgress } from "./progress.ts";
import { report } from "./report.ts";
import { reshape } from "./reshape.ts";
import { reviewOptions } from "./review.ts";

type Check = Extract<Action, { cmd: "check" }>;
type Id = ObligationAssessment["id"];
type Job = { project: Project; inventory: Inventory; run: string; emit: mechanical.Job["emit"] };

const DEFAULT_LIMITS = {
  ms: 120_000,
  bytes: 8 * 1024 ** 2,
  memory: 2 * 1024 ** 3,
  processes: 64,
  scratch: 512 * 1024 ** 2,
};

function assessments() {
  const completed = new Map<Id, ObligationAssessment>();
  const pending = new Map<Id, Deferred.Deferred<void>>();
  let finished = false;
  const wait = Effect.fnUntraced(function* (id: Id) {
    const ready = yield* Deferred.make<void>();
    if (!finished && !completed.has(id)) {
      const gate = pending.get(id) ?? ready;
      pending.set(id, gate);
      yield* Deferred.await(gate);
    }
    return completed.get(id);
  });
  return {
    completed,
    onAssessment: Effect.fnUntraced(function* (result: ObligationAssessment) {
      completed.set(result.id, result);
      const gate = pending.get(result.id);
      if (gate) yield* Deferred.succeed(gate, undefined);
      pending.delete(result.id);
    }),
    finish: Effect.gen(function* () {
      finished = true;
      for (const gate of pending.values()) yield* Deferred.succeed(gate, undefined);
      pending.clear();
    }),
    mechanical: Effect.fnUntraced(function* (ids: readonly Id[]) {
      const results = yield* Effect.forEach(ids, wait);
      return results.filter((result) => result !== undefined);
    }),
  };
}

type Live = ReturnType<typeof assessments> & { reviewed?: review.ReviewResult };
const semantic = Effect.fnUntraced(function* (job: Job, live: Live) {
  const request = { ...job, mechanical: live.mechanical };
  if (job.inventory.mode === "mechanical") return yield* review.execute(job);
  if (!review.selectSemantic(job.inventory).length) {
    const ids = job.inventory.items
      .filter((o) => o.scope === "policy" && o.binding.kind === "embedded")
      .map((o) => o.id);
    const transitions = yield* live.mechanical(ids);
    if (!transitions.some((r) => r.outcome === "unverified")) return yield* review.execute(request);
  }
  const options = yield* reviewOptions();
  if (!options) return yield* review.execute(request);
  const store = yield* StorageService;
  const playbook = yield* store.readPlaybook().pipe(Effect.catch(() => Effect.succeed(null)));
  return yield* review.execute({
    ...request,
    options,
    sessionDir: yield* store.sessionDirectory(job.run),
    playbook: playbook?.entries ?? [],
  });
});

function combine(live: Live, reviewed: review.ReviewResult) {
  const checks = [...live.completed.values()];
  const { inventory, results } = reviewed;
  if (!inventory) return [...checks, ...results];
  const semantic = new Set(review.selectSemantic(inventory).map((item) => item.id));
  return [...checks.filter((r) => r.outcome !== "unverified" || !semantic.has(r.id)), ...results];
}

const execute = Effect.fn("tenet.cli.verify")(function* (job: Job, live: Live) {
  const io = yield* CliIO;
  const checks = mechanical
    .execute({ ...job, analyzers, limits: DEFAULT_LIMITS, onAssessment: live.onAssessment })
    .pipe(
      Effect.as(true),
      Effect.catch(() => io.err("tenet: Mechanical verification failed.\n").pipe(Effect.as(false))),
      Effect.ensuring(live.finish),
    );
  const failed: review.ReviewResult = {
    results: [],
    end: "failed",
    error: "Semantic review failed.",
    costUsd: 0,
  };
  const reviewTask = semantic(job, live).pipe(
    Effect.tap((result) =>
      Effect.sync(() => {
        live.reviewed = result;
      }),
    ),
    Effect.catch(() => Effect.succeed(failed)),
  );
  const [success, reviewed] = yield* Effect.all([checks, reviewTask], {
    concurrency: job.inventory.mode === "full" ? 2 : 1,
  });
  if (reviewed.error) yield* io.err("tenet: Semantic review failed.\n");
  const end: End = success ? reviewed.end : "failed";
  return end;
});

const verify = Effect.fnUntraced(function* (
  action: Check,
  project: Project,
  run: string,
  start: number,
  cost: () => number,
) {
  const store = yield* StorageService;
  const inventory = yield* compile(project, action.scope, action.mode);
  const live: Live = assessments();
  const progress = yield* liveProgress(inventory, run, action.format, start);
  const job = { inventory, project, run, emit: progress.emit };
  const policies = { base: project.base.policy, head: project.head.policy };
  const finalize = Effect.fnUntraced(function* (end: End) {
    const { reviewed } = live;
    const results = reviewed ? combine(live, reviewed) : [...live.completed.values()];
    const costUsd = reviewed?.costUsd ?? cost();
    yield* Effect.annotateCurrentSpan({ cost_usd: costUsd, end });
    const sealed = yield* seal(
      run,
      reviewed?.inventory ?? inventory,
      results,
      progress.timing(),
      end,
      costUsd,
      policies,
    );
    yield* progress.finish(sealed);
    return sealed;
  });
  const publish = Effect.fnUntraced(function* (sealed: Sealed) {
    yield* store.publish(sealed);
    return yield* report(sealed, action.format);
  });
  // Preserve completed assessments when interruption stops the concurrent workers.
  return yield* Effect.uninterruptibleMask((restore) =>
    Effect.gen(function* () {
      const work = execute(job, live).pipe(Effect.flatMap(finalize));
      const sealed = yield* restore(work).pipe(
        Effect.onInterrupt(() =>
          finalize("cancelled").pipe(Effect.flatMap(publish), Effect.catch(Effect.logError)),
        ),
      );
      return yield* publish(sealed);
    }),
  );
});

export const check = Effect.fnUntraced(function* (action: Check, services: Services) {
  const sandbox = services.sandbox ?? mechanical.SandboxLive;
  if (action.mode === "reshape")
    return yield* reshape(action.format, DEFAULT_LIMITS).pipe(
      commandSpan("reshape"),
      Effect.provide(sandbox),
    );
  const io = yield* CliIO;
  const root = yield* io.cwd;
  const layers = Layer.mergeAll(
    sandbox,
    review.reviewProviderLayer(services.provider),
    storageLayer(root),
  );
  const start = performance.now();
  const run = "R" + crypto.randomUUID();
  const observer = observeRun();
  const { base, overlay } = action;
  return yield* Effect.gen(function* () {
    const store = yield* StorageService;
    observer.attach(yield* store.createRunSpanSink(run));
    return yield* Effect.scoped(
      Effect.gen(function* () {
        const project = yield* openProject({ root, base, overlay, cache: store.cache }, standards);
        return yield* verify(action, project, run, start, observer.cost);
      }),
    );
  }).pipe(
    Effect.provide(layers),
    commandSpan("check", { run, mode: action.mode }),
    Effect.provide(observer.layer),
    Effect.scoped,
  );
});
