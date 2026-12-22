import { Clock, Context, Deferred, Effect, Exit, Layer, Scope, Semaphore } from "effect";
import type { Digest } from "../snapshot/index.ts";
import type { Project, ChecklistPlan } from "../contracts/index.ts";
import * as Sandbox from "../sandbox/index.ts";
import { inventory, type Job, type ProbeInputs } from "./targets.ts";
import { consumed } from "./key.ts";
import { type ProbeReceipt, lookup, persist, reusable } from "./receipt.ts";
import type { Probes, ProbeState, ProbeStore, Settled } from "./types.ts";
import { invalid, type ToolsError, toolsError, validate } from "./errors.ts";
import { EmbeddedExecution, remoteProbe } from "./embedded.ts";
import { prepareEvidence, verifyPrerequisites } from "./examples.ts";
import { NativePermits, gap, prewarmInstallation, withProbeInventory } from "./manifest.ts";

export { EmbeddedExecution };
type Options = {
  deadline: number;
  embedded: typeof EmbeddedExecution.Service;
  scope: Scope.Scope;
  store: ProbeStore;
  fresh: boolean;
  limits: Sandbox.Limits;
  permits: Semaphore.Semaphore;
  jobs: Map<Digest, Job>;
};
type Gate = Deferred.Deferred<ProbeReceipt, ToolsError>;

type Admission = { id: Digest; dependency?: boolean };
type CacheRequest = {
  job: Job;
  prior: readonly Settled[];
  batch?: ReadonlyMap<Digest, ProbeReceipt> | undefined;
};

class Registry {
  readonly gates = new Map<Digest, Gate>();
  readonly settled = new Map<Digest, Settled>();
  #poisoned?: ToolsError;
  #deadline: number;
  sealed = false;
  primed = false;
  constructor(readonly options: Options) {
    this.#deadline = options.deadline;
  }

  readonly cache = Effect.fnUntraced({ self: this }, function* (request: CacheRequest) {
    const { job, prior, batch } = request;
    const { store, fresh, limits } = this.options;
    if (fresh || this.primed || !job.available || prior.some((p) => !reusable(p.receipt)))
      return null;
    const header = consumed(job.header, prior);
    const raw = batch ? batch.get(header.key) : yield* store.get(header.key);
    const hit = yield* lookup(raw, header, job.native, limits.bytes);
    if (!hit) return null;
    const checked = yield* Effect.result(Sandbox.frozenExecution(job.validate(hit.receipt)));
    return checked._tag === "Success" ? hit : null;
  });

  reason(id: Digest) {
    const job = this.options.jobs.get(id);
    if (!job || this.settled.has(id)) return;
    return job.target.dependsOn.some((key) => !this.settled.has(key))
      ? "prerequisite pending"
      : "receipt unavailable";
  }
  readonly validate = Effect.fn("tenet.tools.validateReceipts")({ self: this }, function* () {
    const { jobs, store, fresh } = this.options;
    if (fresh || this.primed || (yield* Clock.currentTimeMillis) >= this.#deadline) return;
    const keys = [...jobs.values()].filter((j) => j.available).map((j) => j.header.key);
    const batch = store.getMany ? yield* store.getMany(keys) : undefined;
    const hits = new Map<Digest, Settled>();
    // Inventory inserts jobs after their prerequisites, independently of menu sort order.
    for (const [id, job] of jobs) {
      const prior = job.target.dependsOn.flatMap((key) => hits.get(key) ?? []);
      if (prior.length !== job.target.dependsOn.length) continue;
      const hit = yield* this.cache({ job, prior, batch });
      if (hit) hits.set(id, hit);
    }
    for (const [id, hit] of hits) if (!this.gates.has(id)) this.settled.set(id, hit);
    this.primed = true;
  });
  readonly fence = Effect.fn("tenet.tools.validationFence")(
    { self: this },
    function* (targets: readonly Digest[]) {
      const required = new Set(targets);
      for (const id of required) {
        const job = this.options.jobs.get(id);
        if (!job) return yield* invalid("Unknown target at publication");
        for (const dep of job.target.dependsOn) required.add(dep);
        if (!job.native || !job.available) continue;
        const result = this.settled.get(id);
        yield* job.validate(result?.receipt);
      }
    },
    Sandbox.batchInstallations,
    Effect.mapError(toolsError),
    Effect.tapError((error) =>
      Effect.sync(() => {
        this.#poisoned = error;
      }),
    ),
  );

  readonly prerequisite = Effect.fnUntraced({ self: this }, function* (id: Digest) {
    const { prerequisites } = this.options.embedded;
    if (!prerequisites) return yield* this.wait({ id, dependency: true });
    const item = prerequisites.get(id);
    if (!item) return yield* invalid("Missing prerequisite");
    return item;
  });

  readonly execute = Effect.fnUntraced({ self: this }, function* (job: Job) {
    const run = Effect.suspend(() => job.run(job.subjects)).pipe(
      Effect.withSpan("tenet.tools.executeProbe", { attributes: { adapter: job.target.tool } }),
    );
    const task = job.native
      ? Sandbox.frozenExecution(run)
      : Sandbox.withinDeadline("embedded", run);
    return yield* Effect.provideService(task, NativePermits, this.options.permits);
  });

  readonly perform = Effect.fnUntraced({ self: this }, function* (job: Job) {
    const { store, embedded } = this.options;
    yield* Sandbox.remainingFor("admission");
    const prior = yield* Effect.forEach(job.target.dependsOn, this.prerequisite, {
      concurrency: "unbounded",
    });
    const hit = yield* this.cache({ job, prior });
    if (hit) return hit;

    const header = consumed(job.header, prior);
    if (job.remote && embedded.run) {
      const remote = yield* remoteProbe({ run: embedded.run, header, prior, store }).pipe(
        Effect.withSpan("tenet.tools.remoteProbe", { attributes: { adapter: job.target.tool } }),
      );
      if (remote) return remote;
    }

    const requirements = job.requirements;
    const receipts = prior.map((item) => item.receipt);
    yield* prepareEvidence({ requirements, receipts });
    const outcome = yield* this.execute(job);
    return yield* persist(store, header, verifyPrerequisites({ requirements, receipts, outcome }));
  });

  readonly work = Effect.fn("tenet.tools.run")({ self: this }, function* (job: Job) {
    const result = yield* this.perform(job).pipe(
      Effect.provideService(Sandbox.ProbeDeadline, this.#deadline),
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
  });

  register({ id, dependency }: Admission) {
    return Effect.uninterruptibleMask((restore) =>
      Effect.gen({ self: this }, function* () {
        if (this.#poisoned) return yield* this.#poisoned;
        const gate = yield* Deferred.make<ProbeReceipt, ToolsError>();
        const deadline = yield* Sandbox.ProbeDeadline;
        const prior = this.gates.get(id);
        if (prior) return prior;
        const job = this.options.jobs.get(id);
        if (!job) return yield* invalid("Unknown probe " + id);
        const settled = this.settled.get(id);
        if (!settled && this.sealed && !dependency) return yield* invalid("Probe admission sealed");
        this.#deadline = Math.min(this.#deadline, deadline);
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

  wait(request: Admission): Effect.Effect<Settled, ToolsError> {
    return Effect.gen({ self: this }, function* () {
      const gate = yield* this.register(request);
      yield* Deferred.await(gate);
      if (this.#poisoned) return yield* this.#poisoned;
      const state = this.settled.get(request.id);
      if (!state) return yield* invalid("Missing probe result");
      return state;
    });
  }

  peek(id: Digest): Effect.Effect<ProbeState, ToolsError> {
    return Effect.gen({ self: this }, function* () {
      const job = this.options.jobs.get(id);
      if (!job) return yield* invalid("Unknown probe " + id);
      if (this.primed || this.gates.has(id) || this.settled.has(id)) return yield* this.current(id);
      const deadline = Math.min(this.#deadline, yield* Sandbox.ProbeDeadline);
      if ((yield* Clock.currentTimeMillis) >= deadline) return yield* this.current(id);
      const prior = [];
      for (const dep of job.target.dependsOn) {
        const state = yield* this.peek(dep);
        if (state.state !== "settled") return { state: "ready" } satisfies ProbeState;
        prior.push(state);
      }
      const hit = yield* this.cache({ job, prior });
      if (hit && !this.gates.has(id)) this.settled.set(id, hit);
      return yield* this.current(id);
    });
  }

  current(id: Digest): Effect.Effect<ProbeState, ToolsError> {
    return Effect.gen({ self: this }, function* () {
      if (this.#poisoned) return yield* this.#poisoned;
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

type OpenRequest = ProbeInputs & { fresh: boolean };
type Open = (
  project: Project,
  plan: ChecklistPlan,
  store: ProbeStore,
  fresh: boolean,
  limits: Sandbox.Limits,
  options?: { embeddedOnly?: boolean },
) => Effect.Effect<Probes, ToolsError, Scope.Scope>;
type Service = { readonly open: Open; readonly prewarm?: ReturnType<typeof prewarmInstallation> };

export class ProbeService extends Context.Service<ProbeService, Service>()(
  "tenet/tools/ProbeService",
) {
  static openWith(start: (request: OpenRequest) => ReturnType<Open>): Open {
    return (project, plan, store, fresh, limits, options) =>
      start({ project, plan, store, fresh, limits, ...options });
  }
}

export const ProbeLive = Layer.effect(
  ProbeService,
  Effect.gen(function* () {
    const sandbox = yield* Sandbox.SandboxService;
    const open = ProbeService.openWith(
      Effect.fn("tenet.tools.open")(function* (request) {
        const { project, store, fresh } = request;
        const embedded = yield* EmbeddedExecution;
        const limits = yield* validate(Sandbox.Limits, request.limits);
        const work = inventory({ ...request, sandbox, limits });
        const { menu, jobs } = yield* withProbeInventory(project, fresh, work);
        const scope = yield* Effect.scope;
        // Raising a command's limit cannot multiply the default aggregate reservation.
        const limit = Math.max(
          1,
          Math.min(4, Math.floor((4 * Sandbox.defaults.memory) / limits.memory)),
        );
        const permits = yield* Semaphore.make(limit);
        const deadline = yield* Sandbox.ProbeDeadline;
        const options = { scope, store, fresh, limits, permits, jobs, embedded, deadline };
        const registry = new Registry(options);
        return {
          menu,
          reason: (id) => registry.reason(id),
          validate: registry.validate,
          fence: registry.fence,
          peek: (id) => registry.peek(id),
          start: (id) => Effect.flatMap(registry.register({ id }), () => registry.current(id)),
          await: (id) => registry.wait({ id }),
          drain: () => registry.drain(),
        } satisfies Probes;
      }),
    );
    return { open, prewarm: prewarmInstallation(sandbox) };
  }),
);
