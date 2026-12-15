import { Deferred, Effect, Layer, Scope, Exit, Schema } from "effect";
import {
  health,
  ClauseFilter,
  preparePlan,
  openProject,
  type Inventory,
  type Project,
} from "../contracts/index.ts";
import {
  prepareInventory,
  type End,
  type Sealed,
  type ObligationAssessment,
} from "../evidence/index.ts";
import * as mechanical from "../mechanical/index.ts";
import * as review from "../review/index.ts";
import { analyzers, standards, implementation } from "../packs/index.ts";
import { storageLayer, StorageService } from "../storage/index.ts";
import type { Action, Services } from "./definitions.ts";
import { CliIO, usage } from "./io.ts";
import { commandSpan, observeRun } from "./observability.ts";
import { liveProgress } from "./progress.ts";
import { report } from "./report.ts";
import { identity, projection } from "./repository.ts";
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
  const native = new Map<Id, mechanical.NativeExecution>();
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
    native,
    onAssessment: Effect.fnUntraced(function* (
      result: ObligationAssessment,
      target?: mechanical.NativeExecution,
    ) {
      if (target) native.set(result.id, target);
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
  if (job.inventory.mode === "mechanical")
    return (yield* checks) ? ("finished" as const) : ("failed" as const);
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
    concurrency: 2,
  });
  if (reviewed.error) yield* io.err("tenet: Semantic review failed.\n");
  const end: End = success ? reviewed.end : "failed";
  return end;
});

function inputs({ base, virtual, overlayFile, clauses }: Check) {
  return {
    ...(base ? { base } : {}),
    ...(virtual ? { overlay: virtual } : {}),
    ...(overlayFile ? { overlay_file: overlayFile } : {}),
    ...(clauses ? { clauses } : {}),
  };
}

function planning(project: Project, action: Check, store: typeof StorageService.Service) {
  return preparePlan(
    project,
    action.scope,
    action.mode,
    action.clauses,
    store.cache.chunks,
    implementation,
  );
}

const verify = Effect.fnUntraced(function* (
  action: Check,
  project: Project,
  run: string,
  start: number,
  cost: () => number,
  before: string | null,
  sandbox: typeof mechanical.SandboxLive,
) {
  const store = yield* StorageService;
  const plan = yield* planning(project, action, store);
  const prepared = yield* prepareInventory(plan.inventory);
  const { inventory } = prepared;
  const { head } = project;
  const paths = (yield* head.runtime.run(head.snapshot.glob, "**/*")).value;
  const coverage = health(head.policy, paths);
  const cache = yield* projection(head, coverage, before);
  const live: Live = assessments();
  const scope = yield* Scope.fork(yield* Effect.scope);
  const services = yield* Layer.buildWithScope(scope)(sandbox);
  const progress = yield* liveProgress(inventory, run, action.format, start);
  const job = { inventory, project, run, emit: progress.emit };
  const policies = { base: project.base.policy, head: project.head.policy };
  const finalize = Effect.fnUntraced(function* (end: End) {
    const { reviewed } = live;
    const results = reviewed ? combine(live, reviewed) : [...live.completed.values()];
    const costUsd = reviewed?.costUsd ?? cost();
    yield* Effect.annotateCurrentSpan({ cost_usd: costUsd, end });
    const final = reviewed?.inventory ? yield* prepareInventory(reviewed.inventory) : prepared;
    yield* progress.sealing;
    const timing = progress.timing();
    const context = { health: coverage, inputs: inputs(action), native: live.native };
    const sealed = yield* final.seal(run, results, timing, end, costUsd, policies, context);
    yield* progress.finish(sealed);
    return sealed;
  });
  const publish = Effect.fnUntraced(function* (sealed: Sealed) {
    if (sealed.manifest.end === "finished") yield* plan.save;
    yield* store.publish(sealed, cache);
    return yield* report(sealed, action.format, action.includeExcluded);
  });
  const work = execute(job, live).pipe(Effect.provide(services));
  return yield* settle(work, scope, (end) => Effect.flatMap(finalize(end), publish));
});

function settle<A, E, R, S, X>(
  work: Effect.Effect<End, X, S>,
  scope: Scope.Closeable,
  finish: (end: End) => Effect.Effect<A, E, R>,
) {
  // Preserve completed assessments when interruption stops the concurrent workers.
  return Effect.uninterruptibleMask((restore) =>
    Effect.gen(function* () {
      const end = yield* restore(work).pipe(
        Effect.onInterrupt(() => finish("cancelled").pipe(Effect.catch(Effect.logError))),
      );
      // All native readers have finished. Await cleanup and publication together.
      const [exit] = yield* Effect.all(
        [finish(end), Scope.close(scope, Exit.void).pipe(Effect.withSpan("tenet.cli.cleanup"))],
        {
          concurrency: 2,
        },
      );
      return exit;
    }),
  );
}
export const check = Effect.fnUntraced(function* (action: Check, services: Services) {
  const valid = (ids: readonly string[]): boolean => Schema.is(ClauseFilter)(ids);
  if (action.clauses && !valid(action.clauses)) {
    const seen = new Set<string>();
    const bad = action.clauses.filter((id) => {
      if (!Schema.is(ClauseFilter)([id]) || seen.has(id)) return true;
      seen.add(id);
      return false;
    });
    return yield* usage(
      "Invalid or repeated --clause " + bad.join(", ") + ". Try universal@1#file-ceiling.",
    );
  }
  const sandbox = services.sandbox ?? mechanical.SandboxLive;
  if (action.mode === "reshape")
    return yield* reshape(action.format, DEFAULT_LIMITS).pipe(
      commandSpan("reshape"),
      Effect.provide(sandbox),
    );
  const io = yield* CliIO;
  const root = yield* io.cwd;
  const layers = Layer.mergeAll(review.reviewProviderLayer(services.provider), storageLayer(root));
  const start = performance.now();
  const run = "R" + crypto.randomUUID();
  const observer = observeRun(action.trace);
  const { base, overlay } = action;
  return yield* Effect.gen(function* () {
    const store = yield* StorageService;
    if (action.format === "text" || action.format === "json")
      yield* io.err("Preparing repository…\n");
    observer.attach(yield* store.createRunSpanSink(run));
    return yield* Effect.scoped(
      Effect.gen(function* () {
        const before = action.virtual ? null : yield* identity(root);
        const project = yield* openProject(
          { root, base, overlay, headOnly: action.headOnly, cache: store.cache },
          standards,
        );
        return yield* verify(action, project, run, start, observer.cost, before, sandbox);
      }),
    );
  }).pipe(
    Effect.provide(layers),
    commandSpan("check", { run, mode: action.mode }),
    Effect.provide(observer.layer),
    Effect.scoped,
  );
});
