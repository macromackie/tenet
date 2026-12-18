import { Clock, Context, Deferred, Effect, Exit, Layer, Scope, Semaphore } from "effect";
import type { Digest } from "../snapshot/index.ts";
import type { Project, ChecklistPlan } from "../contracts/index.ts";
import {
  batchInstallations,
  inventoryBatch,
  defaults,
  Limits,
  ProbeDeadline,
  remainingFor,
  withinDeadline,
  SandboxService,
} from "../sandbox/index.ts";
import { inventory, type Job } from "./targets.ts";
import { consumed } from "./key.ts";
import { type ProbeReceipt, lookup, persist, reusable } from "./receipt.ts";
import type { Probes, ProbeState, ProbeStore, Settled } from "./types.ts";
import { invalid, type ToolsError, toolsError, validate } from "./errors.ts";
import { prerequisites, verified } from "./examples.ts";
import { gap } from "./manifest.ts";

type Options = {
  scope: Scope.Scope;
  store: ProbeStore;
  fresh: boolean;
  limits: Limits;
  permits: Semaphore.Semaphore;
  jobs: Map<Digest, Job>;
};
type Gate = Deferred.Deferred<ProbeReceipt, ToolsError>;

const prepareEvidence = Effect.fnUntraced(function* (job: Job, receipt: ProbeReceipt) {
  const scope = job.needs.example;
  if (
    scope &&
    (receipt.gaps.length || receipt.diagnostics.length || receipt.inheritedDiagnostics?.length)
  )
    yield* scope.evidence(receipt.adapter, receipt.gaps.length > 0);
});

class Registry {
  readonly gates = new Map<Digest, Gate>();
  readonly settled = new Map<Digest, Settled>();
  private poisoned?: ToolsError;
  sealed = false;
  primed = false;
  constructor(
    readonly options: Options,
    private deadline: number,
  ) {}

  readonly cache = Effect.fnUntraced(
    function* (
      this: Registry,
      job: Job,
      prior: readonly Settled[],
      batch?: ReadonlyMap<Digest, ProbeReceipt>,
    ) {
      const { store, fresh, limits } = this.options;
      if (fresh || this.primed || !job.available || prior.some((p) => !reusable(p.receipt)))
        return null;
      const header = consumed(job.header, prior);
      const raw = batch ? batch.get(header.key) : yield* store.get(header.key);
      const hit = yield* lookup(raw, header, job.native, limits.bytes);
      if (!hit) return null;
      const checked = yield* Effect.result(job.validate(hit.receipt));
      return checked._tag === "Success" ? hit : null;
    }.bind(this),
  );

  reason(id: Digest) {
    const job = this.options.jobs.get(id);
    if (!job || this.settled.has(id)) return;
    return job.target.dependsOn.some((key) => !this.settled.has(key))
      ? "prerequisite pending"
      : "receipt unavailable";
  }

  readonly validate = Effect.fn("tenet.tools.validateReceipts")(
    function* (this: Registry) {
      const { jobs, store, fresh } = this.options;
      if (fresh || this.primed || (yield* Clock.currentTimeMillis) >= this.deadline) return;
      const keys = [...jobs.values()].filter((j) => j.available).map((j) => j.header.key);
      const batch = store.getMany ? yield* store.getMany(keys) : undefined;
      const hits = new Map<Digest, Settled>();
      // Inventory inserts jobs after their prerequisites, independently of menu sort order.
      for (const [id, job] of jobs) {
        const prior = job.target.dependsOn.flatMap((key) => hits.get(key) ?? []);
        if (prior.length !== job.needs.size) continue;
        const hit = yield* this.cache(job, prior, batch);
        if (hit) hits.set(id, hit);
      }
      for (const [id, hit] of hits) if (!this.gates.has(id)) this.settled.set(id, hit);
      this.primed = true;
    }.bind(this),
    batchInstallations,
    Effect.mapError(toolsError),
  );

  readonly fence = Effect.fn("tenet.tools.validationFence")(
    function* (this: Registry, targets: readonly Digest[]) {
      const required = new Set(targets);
      for (const id of required) {
        const job = this.options.jobs.get(id);
        if (!job) return yield* invalid("Unknown target at publication");
        for (const dep of job.target.dependsOn) required.add(dep);
        if (!job.native || !job.available) continue;
        const result = this.settled.get(id);
        if (!result || result.receipt.exit !== null) yield* job.validate(result?.receipt);
      }
    }.bind(this),
    batchInstallations,
    Effect.mapError(toolsError),
    Effect.tapError((error) =>
      Effect.sync(() => {
        // No consumer can reuse a result from an invalidated publication batch.
        this.poisoned = error;
      }),
    ),
  );

  readonly perform = Effect.fnUntraced(
    function* (this: Registry, job: Job) {
      const { permits, store } = this.options;
      const { dependsOn } = job.target;
      yield* remainingFor("admission");
      const prior = yield* Effect.forEach(dependsOn, (key) => this.wait(key, true), {
        concurrency: "unbounded",
      });
      const hit = yield* this.cache(job, prior);
      if (hit) return hit;
      const receipts = prior.map((s) => s.receipt);
      for (const receipt of receipts) yield* prepareEvidence(job, receipt);
      const failed = receipts.filter((r) => !verified(job.needs, r));
      // Prepared.run validates the installation before staging and after execution.
      const run = Effect.suspend(() => job.run(job.subjects)).pipe(
        Effect.withSpan("tenet.tools.executeProbe"),
      );
      const outcome = yield* job.native
        ? Effect.scoped(Effect.andThen(withinDeadline("admission", permits.takeScoped(1)), run))
        : withinDeadline("embedded", run);
      return yield* persist(
        store,
        consumed(job.header, prior),
        prerequisites(outcome, receipts, failed),
      );
    }.bind(this),
  );

  readonly work = Effect.fn("tenet.tools.run")(
    function* (this: Registry, job: Job) {
      const result = yield* this.perform(job).pipe(
        Effect.provideService(ProbeDeadline, this.deadline),
        Effect.catchTag("SandboxDeadlineError", (error) =>
          Effect.andThen(
            Effect.annotateCurrentSpan({ ...error.timeout }),
            persist(this.options.store, job.header, gap(error.message, "interrupted")),
          ),
        ),
      );
      this.settled.set(job.target.id, result);
      yield* Effect.annotateCurrentSpan({
        adapter: job.target.tool,
        result: result.receipt.result,
      });
      return result.receipt;
    }.bind(this),
  );

  register(id: Digest, dependency: boolean): Effect.Effect<Gate, ToolsError> {
    return Effect.uninterruptibleMask((restore) =>
      Effect.gen({ self: this }, function* () {
        if (this.poisoned) return yield* this.poisoned;
        const gate = yield* Deferred.make<ProbeReceipt, ToolsError>();
        const deadline = yield* ProbeDeadline;
        const prior = this.gates.get(id);
        if (prior) return prior;
        const job = this.options.jobs.get(id);
        if (!job) return yield* invalid("Unknown probe " + id);
        const settled = this.settled.get(id);
        if (!settled && this.sealed && !dependency) return yield* invalid("Probe admission sealed");
        this.deadline = Math.min(this.deadline, deadline);
        this.gates.set(id, gate);
        const task = settled ? Effect.succeed(settled.receipt) : this.work(job);
        const runner = restore(task).pipe(Effect.onExit((exit) => Deferred.done(gate, exit)));
        const start = yield* Effect.exit(
          Effect.forkIn(runner, this.options.scope, { startImmediately: true }),
        );
        if (Exit.isFailure(start)) yield* Deferred.done(gate, Exit.failCause(start.cause));
        return gate;
      }),
    );
  }

  wait(id: Digest, dependency = false): Effect.Effect<Settled, ToolsError> {
    return Effect.gen({ self: this }, function* () {
      const gate = yield* this.register(id, dependency);
      yield* Deferred.await(gate);
      if (this.poisoned) return yield* this.poisoned;
      const state = this.settled.get(id);
      if (!state) return yield* invalid("Missing probe result");
      return state;
    });
  }

  peek(id: Digest): Effect.Effect<ProbeState, ToolsError> {
    return Effect.gen({ self: this }, function* () {
      const job = this.options.jobs.get(id);
      if (!job) return yield* invalid("Unknown probe " + id);
      if (this.primed || this.gates.has(id) || this.settled.has(id)) return yield* this.current(id);
      const deadline = Math.min(this.deadline, yield* ProbeDeadline);
      if ((yield* Clock.currentTimeMillis) >= deadline) return yield* this.current(id);
      const prior = [];
      for (const dep of job.target.dependsOn) {
        const state = yield* this.peek(dep);
        if (state.state !== "settled") return { state: "ready" } satisfies ProbeState;
        prior.push(state);
      }
      const hit = yield* this.cache(job, prior);
      if (hit && !this.gates.has(id)) this.settled.set(id, hit);
      return yield* this.current(id);
    });
  }

  current(id: Digest): Effect.Effect<ProbeState, ToolsError> {
    return Effect.gen({ self: this }, function* () {
      if (this.poisoned) return yield* this.poisoned;
      const gate = this.gates.get(id);
      if (gate && (yield* Deferred.isDone(gate))) yield* Deferred.await(gate);
      return this.settled.get(id) ?? ({ state: gate ? "running" : "ready" } satisfies ProbeState);
    });
  }

  drain() {
    return Effect.gen({ self: this }, function* () {
      this.sealed = true;
      const exits = [];
      for (const gate of this.gates.values()) exits.push(yield* Effect.exit(Deferred.await(gate)));
      for (const exit of exits) if (Exit.isFailure(exit)) return yield* exit;
      return;
    });
  }
}

export class ProbeService extends Context.Service<
  ProbeService,
  {
    readonly open: (
      project: Project,
      plan: ChecklistPlan,
      store: ProbeStore,
      fresh: boolean,
      limits: Limits,
    ) => Effect.Effect<Probes, ToolsError, Scope.Scope>;
  }
>()("tenet/tools/ProbeService") {}

export const ProbeLive = Layer.effect(
  ProbeService,
  Effect.gen(function* () {
    const sandbox = yield* SandboxService;
    const open = Effect.fn("tenet.tools.open")(function* (
      project: Project,
      plan: ChecklistPlan,
      store: ProbeStore,
      fresh: boolean,
      raw: Limits,
    ) {
      const limits = yield* validate(Limits, raw);
      const { menu, jobs } = yield* inventoryBatch(
        inventory({ sandbox, project, plan, store, limits }),
        fresh,
      ).pipe(Effect.mapError(toolsError));
      const scope = yield* Effect.scope;
      // Raising a command's limit cannot multiply the default aggregate reservation.
      const reserved = Math.floor((4 * defaults.memory) / limits.memory);
      const permits = yield* Semaphore.make(Math.max(1, Math.min(4, reserved)));
      const registry = new Registry(
        { scope, store, fresh, limits, permits, jobs },
        yield* ProbeDeadline,
      );
      return {
        menu,
        reason: (id) => registry.reason(id),
        validate: registry.validate,
        fence: registry.fence,
        peek: (id) => registry.peek(id),
        start: (id) => Effect.flatMap(registry.register(id, false), () => registry.current(id)),
        await: (id) => registry.wait(id),
        drain: () => registry.drain(),
      } satisfies Probes;
    });
    return { open };
  }),
);
