import { Clock, Context, Deferred, Effect, Exit, Metric, type Scope, Semaphore } from "effect";
import { loadBatch, type QueryBatch, type Selection } from "./batch.ts";
import { Dependencies, direct, node, WaitGraph } from "./dependencies.ts";
import { type KernelError, QueryConcurrencyError, QueryInvalidError } from "./errors.ts";
import { type Digest, fingerprint, Json, queryId } from "./fingerprint.ts";
import type { PersistenceAdapter, Query, QueryRuntime, Trace } from "./index.ts";
import { queriesTotal, queriesReusedTotal, queryDurationMs } from "./observability.ts";
import { createReader, type Evaluation } from "./reader.ts";
import { Scheduler } from "./scheduler.ts";
import { decodeSchema, Key, loadMemo } from "./validate.ts";

type Task<O extends Json, E, R> = {
  id: Digest;
  key: Key;
  query: Query<Json, O, E, R>;
};
type Lookup = (key: Key, parent: Digest) => Effect.Effect<Trace<Json> | undefined>;
type Completion<O extends Json, E> = Exit.Exit<Evaluation<O>, E | KernelError>;
type Flight<E = unknown> = {
  owner: object;
  result: Effect.Effect<Completion<Json, E>>;
};

// Only the query that created a flight knows its domain error type.
function sameQuery<O extends Json, E, R>(
  flight: Flight,
  query: Query<Json, O, E, R>,
): flight is Flight<E> {
  return flight.owner === query;
}

const decodeKey = decodeSchema(Key);
const decodeJson = decodeSchema(Json);
const querySpan = Effect.fn("tenet.kernel.query");
const measure = querySpan(function* <O extends Json, E, R>(
  query: Query<Json, O, E, R>,
  work: Effect.Effect<Evaluation<O>, E | KernelError, R>,
) {
  yield* Effect.annotateCurrentSpan({
    "query.name": query.name,
    "query.version": query.version,
    "query.kind": query.kind,
    "query.reused": false,
  });
  yield* Metric.update(queriesTotal, 1);
  const start = yield* Clock.currentTimeNanos;
  const result = yield* work.pipe(
    Effect.ensuring(
      Effect.flatMap(Clock.currentTimeNanos, (end) =>
        Metric.update(queryDurationMs, Number(end - start) / 1e6),
      ),
    ),
  );
  if (result.trace.reused) {
    yield* Effect.annotateCurrentSpan("query.reused", true);
    yield* Metric.update(queriesReusedTotal, 1);
  }
  return result;
});

class Runtime implements QueryRuntime {
  private readonly registry = new Map<string, Lookup>();
  private readonly verified = new Map<Digest, Trace<Json>>();
  private readonly running = new Map<Digest, Flight>();
  private readonly waits = new WaitGraph();
  private batch?: QueryBatch;

  beginBatch(key: Digest, previous: Digest, select: Selection) {
    if (!this.cache?.chunks) return Effect.void;
    return Effect.map(loadBatch(this.cache.chunks, key, previous, select), (batch) => {
      this.batch = batch;
    });
  }

  saveBatch() {
    return this.batch?.save(this.verified) ?? Effect.void;
  }

  constructor(
    private readonly cache: PersistenceAdapter | null,
    private readonly scheduler: Scheduler,
  ) {}

  register<I extends Json, O extends Json, E, R>(query: Query<I, O, E, R>) {
    return this.scheduler.track(this.bind(query));
  }

  private bind<O extends Json, E, R>(query: Query<Json, O, E, R>) {
    return Effect.map(Effect.context<R>(), (services) => {
      this.registry.set(query.name, (key, parent) => {
        if (key.version !== query.version) return Effect.succeed(undefined);
        // Revalidation can use the registered services but must keep the current parent span.
        return this.request(query, key.input, parent, false, queryId(key)).pipe(
          Effect.updateContext((current: Context.Context<never>) =>
            Context.merge(services, current),
          ),
          Effect.map(({ trace, reusable }) => (reusable ? trace : undefined)),
          Effect.catch(() => Effect.succeed(undefined)),
        );
      });
    });
  }

  run<I extends Json, O extends Json, E, R>(
    query: Query<I, O, E, R>,
    input: I,
    options?: { fresh?: boolean },
  ) {
    return this.scheduler.track(
      Effect.map(this.request(query, input, undefined, options?.fresh === true), (r) => r.trace),
    );
  }

  close() {
    return Effect.map(this.scheduler.close(), () => {
      this.verified.clear();
      this.registry.clear();
    });
  }

  private request<O extends Json, E, R>(
    query: Query<Json, O, E, R>,
    raw: Json,
    parent?: Digest,
    fresh = false,
    expected?: Digest,
  ): Effect.Effect<Evaluation<O>, E | KernelError, R> {
    const work = Effect.gen({ self: this }, function* () {
      const input = yield* query.input(raw);
      const key = yield* decodeKey({ name: query.name, version: query.version, input });
      const id = queryId(key);
      if (expected && id !== expected)
        return yield* new QueryInvalidError({ message: "Changed dependency key" });
      yield* this.bind(query);
      const start = this.start({ id, key, query }, fresh);
      return yield* parent ? this.waits.wait(parent, id, key.name, start) : start;
    });
    return measure(query, work);
  }

  private start<O extends Json, E, R>(
    task: Task<O, E, R>,
    fresh: boolean,
  ): Effect.Effect<Evaluation<O>, E | KernelError, R> {
    return Effect.gen({ self: this }, function* () {
      const { id, query } = task;
      const verified = this.verified.get(id);
      if (!fresh && verified) {
        const value = yield* query.output(verified.value);
        if (query.reusable?.(value) !== false) {
          return { trace: { ...verified, value, reused: true }, reusable: true };
        }
      }
      const done = yield* Deferred.make<Completion<O, E>>();
      return yield* Effect.uninterruptibleMask((restore) => {
        const prior = this.running.get(id);
        if (!prior) {
          this.verified.delete(id);
          return this.schedule(task, fresh, done, restore);
        }
        return restore(this.join(task, prior, fresh));
      });
    });
  }

  private join<O extends Json, E, R>(
    task: Task<O, E, R>,
    prior: Flight,
    fresh: boolean,
  ): Effect.Effect<Evaluation<O>, E | KernelError, R> {
    const { query } = task;
    if (fresh || !sameQuery(prior, query)) {
      return Effect.andThen(prior.result, this.start(task, fresh));
    }
    return Effect.gen({ self: this }, function* () {
      const exit = yield* prior.result;
      // Cancellation belongs to the owner. A live waiter can take over the key.
      if (Exit.hasInterrupts(exit)) return yield* this.start(task, false);
      const { trace, reusable } = yield* exit;
      const value = yield* query.output(trace.value);
      return { trace: { ...trace, value }, reusable };
    });
  }

  private schedule<O extends Json, E, R>(
    task: Task<O, E, R>,
    fresh: boolean,
    done: Deferred.Deferred<Completion<O, E>>,
    restore: <A, X, S>(effect: Effect.Effect<A, X, S>) => Effect.Effect<A, X, S>,
  ) {
    const { id, query } = task;
    this.running.set(id, { owner: query, result: Deferred.await(done) });
    return restore(this.compute(task, fresh)).pipe(
      Effect.onExit((exit) => {
        if (Exit.isSuccess(exit) && exit.value.reusable) this.verified.set(id, exit.value.trace);
        this.running.delete(id);
        return Effect.asVoid(Deferred.succeed(done, exit));
      }),
    );
  }

  private persistence(name: string, kind: string) {
    const mode = this.batch?.select(name) ?? "regular";
    const cache = mode === "regular" && kind === "derived" ? this.cache : null;
    return { mode, cache, batch: mode === "retain" ? this.batch : undefined };
  }

  private compute<O extends Json, E, R>(task: Task<O, E, R>, fresh: boolean) {
    return Effect.gen({ self: this }, function* () {
      const { query, key, id } = task;
      const { mode, cache, batch } = this.persistence(query.name, query.kind);
      if (!fresh) {
        const hit = yield* this.lookup(task, cache, mode);
        if (hit) return { trace: hit, reusable: true };
      }
      const dependencies = new Dependencies();
      const result = yield* this.scheduler.evaluate((suspend) => {
        const reader = createReader(suspend, dependencies, (q, input) =>
          this.request(q, input, id),
        );
        return query.evaluate(reader, key.input);
      });
      const value = yield* query.output(result);
      yield* decodeJson(value);
      const root = node({ key, hash: fingerprint(value) }, dependencies.deps, id);
      const reusable = !dependencies.failedRead && query.reusable?.(value) !== false;
      if (reusable) batch?.changed();
      if (reusable && cache) {
        // Equal results can still have different forward and reverse edges.
        yield* cache.replace(id, { ...root, value, deps: dependencies.deps });
      }
      return { trace: { value, root, deps: direct(root), reused: false }, reusable };
    });
  }

  private lookup<O extends Json, E, R>(
    task: Task<O, E, R>,
    cache: PersistenceAdapter | null,
    mode: ReturnType<Selection>,
  ) {
    if (cache)
      return loadMemo(cache, task.id, task.key, task.query).pipe(
        Effect.flatMap((m) =>
          m ? this.revalidate(task.id, m, m.value, m.deps) : Effect.succeed(undefined),
        ),
      );
    if (mode !== "retain" || !this.batch) return Effect.succeed(undefined);
    const batch = this.batch;
    return batch.lookup(task.id, task.query).pipe(
      Effect.flatMap((hit) => {
        if (!hit || batch.exact) return Effect.succeed(hit);
        if (!hit.deps.length) return Effect.succeed(undefined);
        return this.revalidate(task.id, hit.root, hit.value, hit.deps);
      }),
      Effect.tap((hit) =>
        hit ? Effect.annotateCurrentSpan("query.persisted", true) : Effect.void,
      ),
    );
  }

  private revalidate<O extends Json>(
    id: Digest,
    memo: Trace<O>["root"],
    value: O,
    deps: Trace<O>["deps"],
  ) {
    return Effect.gen({ self: this }, function* () {
      const dependencies = new Dependencies();
      for (const dep of deps) {
        const lookup = this.registry.get(dep.key.name);
        if (!lookup) return;
        const trace = yield* lookup(dep.key, id);
        if (!trace || trace.root.hash !== dep.hash) return;
        dependencies.record(trace);
      }
      const root = node(memo, dependencies.deps, id);
      return { value, root, deps: direct(root), reused: true };
    });
  }
}

export function createRuntime(
  cache: PersistenceAdapter | null,
  limit: number,
): Effect.Effect<QueryRuntime, KernelError, Scope.Scope> {
  if (!Number.isSafeInteger(limit) || limit < 1) {
    return Effect.fail(
      new QueryConcurrencyError({ message: "Query concurrency must be a positive integer" }),
    );
  }
  return Effect.acquireRelease(
    Effect.map(Semaphore.make(limit), (permits) => new Runtime(cache, new Scheduler(permits))),
    (runtime) => runtime.close(),
  );
}
