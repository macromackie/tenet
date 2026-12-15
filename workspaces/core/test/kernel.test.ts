import { expect, spyOn, test } from "bun:test";
import { Cause, Deferred, Effect, Exit, Fiber, Metric, Schema, Scope } from "effect";
import * as K from "../src/kernel/index.ts";

type Scenario = Generator<Effect.Effect<unknown, unknown, Scope.Scope>, void, never>;
function check(name: string, body: () => Scenario) {
  test(name, () => Effect.runPromise(Effect.scoped(Effect.gen(body))));
}

class Cache implements K.PersistenceAdapter {
  readonly entries = new Map<K.Digest, K.Memo>();
  load: K.PersistenceAdapter["load"] = (id) => Effect.sync(() => this.entries.get(id));
  replace = (id: K.Digest, memo: K.Memo) =>
    Effect.asVoid(Effect.sync(() => this.entries.set(id, memo)));
  dependents = () => Effect.succeed([]);
}

const string = K.decodeSchema(Schema.String);
type Text = K.Query<string, string, K.KernelError>;
function query(name: string, evaluate: Text["evaluate"], kind: Text["kind"] = "derived"): Text {
  return { name, version: 1, kind, input: string, output: string, evaluate };
}
const parallel: { concurrency: "unbounded" } = { concurrency: "unbounded" };
const runtime = (cache: K.PersistenceAdapter | null = null) => K.createRuntime(cache, 1);

test("canonical UTF-8, finite JSON and lowercase BLAKE3 identities", () => {
  const value = { z: { "2": -0, "10": "é" }, a: true };
  const bytes = new TextEncoder().encode('{"a":true,"z":{"10":"é","2":0}}');
  expect(K.fingerprint(value)).toBe(K.hashBytes(bytes));
  expect(K.fingerprint([1, 2])).not.toBe(K.fingerprint([2, 1]));
  for (const number of [NaN, Infinity, -Infinity]) {
    expect(Schema.is(K.Json)({ number })).toBe(false);
    expect(() => K.fingerprint({ number })).toThrow();
  }
  const id = K.hashBytes(new Uint8Array());
  expect(id).toBe("b3:af1349b9f5f9a1a6a0404dea36dcc9499bcb25c9adc112b7cc9a93cae41f3262");
  expect(K.isDigest(id)).toBe(true);
  for (const raw of [null, id.slice(1), id.slice(0, -1), id + "0", id.replace("a", "A")]) {
    expect(K.isDigest(raw)).toBe(false);
  }
});

check("equal outputs stop propagation but replace the selected branch", function* () {
  const cache = new Cache();
  function* run(branch: string, right: string) {
    const rt = yield* runtime(cache);
    const snapshot = new Map(Object.entries({ branch, left: "same", right }));
    const file = query("file", (...[, path]) => string(snapshot.get(path)), "input");
    const select = query("select", (r) =>
      Effect.flatMap(r.get(file, "branch"), (k) => r.get(file, k)),
    );
    const report = query("report", (r) => r.get(select, ""));
    yield* rt.register(file);
    yield* rt.register(select);
    return yield* rt.run(report, "");
  }
  const first = yield* run("left", "same");
  const memo = cache.entries.get(K.queryId(first.root.key));
  expect(memo?.deps.map((d) => d.key.name)).toEqual(["select"]);
  const switched = yield* run("right", "same");
  expect(switched.reused).toBe(true);
  expect(
    K.expandDependencies(switched.deps)
      .map((d) => d.key.input)
      .sort(),
  ).toEqual(["", "branch", "right"]);
  expect((yield* run("right", "new")).value).toBe("new");
});

check("first file, first member and version changes invalidate negative reads", function* () {
  const cache = new Cache();
  function* run(file: string | null, members: string[], version = 1) {
    const rt = yield* runtime(cache);
    const lookup: K.Query<string, K.Json> = {
      name: "lookup",
      kind: "input",
      input: string,
      version,
      output: K.decodeSchema(K.Json),
      evaluate: (...[, key]) => Effect.succeed(key === "file" ? file : members),
    };
    yield* rt.register(lookup);
    const report = query("report", (r) => {
      const reads = Effect.all([r.get(lookup, "file"), r.get(lookup, "members")], parallel);
      return Effect.map(reads, (v) => JSON.stringify(v));
    });
    return yield* rt.run(report, "");
  }
  expect((yield* run(null, [])).value).toBe("[null,[]]");
  expect((yield* run("a", [])).value).toBe('["a",[]]');
  expect((yield* run("a", ["a"])).value).toBe('["a",["a"]]');
  expect((yield* run("a", ["a"], 2)).reused).toBe(false);
});

check("strict memo decoding rejects malformed, recursive and duplicate reads", function* () {
  const key = { name: "report", version: 1, input: "" };
  const hash = K.fingerprint("old");
  const memo = { key, value: "old", hash, deps: [] };
  const dep = { key: { ...key, name: "file" }, hash };
  const report = query(key.name, () => Effect.succeed("fresh"));
  const invalid = [
    {},
    { ...memo, extra: 1 },
    { ...memo, key: { ...key, extra: 1 } },
    { ...memo, hash: "b3:0" },
    { ...memo, value: [Infinity] },
    { ...memo, deps: null },
    { ...memo, deps: [{ ...dep, extra: true }] },
    { ...memo, deps: [{ key, hash }] },
    { ...memo, deps: [dep, { ...dep, hash: K.fingerprint("new") }] },
  ];
  expect(Schema.is(K.Memo)(memo)).toBe(true);
  for (const bad of invalid) expect(Schema.is(K.Memo)(bad)).toBe(false);
  for (const raw of [
    ...invalid,
    { ...memo, key: dep.key },
    { ...memo, value: "tampered" },
    { ...memo, value: 0, hash: K.fingerprint(0) },
    { ...memo, deps: [dep] },
    null,
  ]) {
    const cache = new Cache();
    cache.load = () =>
      raw === null
        ? Effect.fail(new K.QueryPersistenceError({ message: "unreadable" }))
        : Effect.succeed(raw);
    const rt = yield* runtime(cache);
    expect((yield* rt.run(report, "")).value).toBe("fresh");
    expect(cache.entries.get(K.queryId(key))?.value).toBe("fresh");
  }
});

check("one slot serves nested parallel reads, deduplicates keys and expires readers", function* () {
  const rt = yield* runtime();
  const calls: string[] = [];
  const read = (s: string) =>
    Effect.as(
      Effect.sync(() => calls.push(s)),
      s,
    );
  const leaf = query("leaf", (...[, s]) => read(s), "input");
  const middle = query("middle", (r, s) => r.get(leaf, s));
  const late = yield* Deferred.make<K.Reader>();
  const root = query("root", (r) => {
    const reads = Effect.forEach(["a", "a", "b"], (s) => r.get(middle, s), parallel);
    const joined = Effect.map(reads, (v) => v.join(""));
    return Effect.andThen(Deferred.succeed(late, r), joined);
  });
  const traces = yield* Effect.all([rt.run(root, ""), rt.run(root, "")], parallel);
  expect(traces.map((t) => t.value)).toEqual(["aab", "aab"]);
  expect(traces.map((t) => K.expandDependencies(t.deps).length)).toEqual([4, 4]);
  expect((yield* rt.run(leaf, "a")).reused).toBe(true);
  expect(calls.sort()).toEqual(["a", "b"]);
  const expired = yield* Deferred.await(late);
  expect(yield* Effect.flip(expired.get(leaf, ""))).toBeInstanceOf(K.QueryExpiredError);
});

check("parent continuations and leaves respect the same concurrency bound", function* () {
  expect(yield* Effect.flip(K.createRuntime(null, 0))).toBeInstanceOf(K.QueryConcurrencyError);
  const rt = yield* K.createRuntime(null, 2);
  let active = 0;
  let peak = 0;
  const work = Effect.gen(function* () {
    peak = Math.max(peak, ++active);
    yield* Effect.yieldNow;
    active--;
  });
  const leaf = query("leaf", (...[, k]) => Effect.as(work, k));
  const root = query("root", (r, k) =>
    Effect.andThen(work, r.get(leaf, k)).pipe(Effect.tap(() => work)),
  );
  yield* Effect.forEach(["a", "b", "c", "d"], (k) => rt.run(root, k), parallel);
  expect(peak).toBe(2);
});

check("recursive and independently started circular waits fail with QueryCycleError", function* () {
  const rt = yield* K.createRuntime(null, 3);
  const self: Text = query("self", (r) => r.get(self, ""));
  expect(yield* Effect.flip(rt.run(self, ""))).toBeInstanceOf(K.QueryCycleError);
  const ready = yield* Deferred.make<void>();
  let started = 0;
  const cycle: Text = query("cycle", (r, k) => {
    const next = r.get(cycle, String((Number(k) + 1) % 3));
    const barrier = ++started === 3 ? Deferred.succeed(ready, undefined) : Deferred.await(ready);
    return Effect.andThen(barrier, next);
  });
  const run = (k: string) => Effect.flip(rt.run(cycle, k));
  for (const e of yield* Effect.forEach(["0", "1", "2"], run, parallel)) {
    expect(e).toBeInstanceOf(K.QueryCycleError);
  }
});

check("interruption releases the slot without publishing partial work", function* () {
  const cache = new Cache();
  const rt = yield* runtime(cache);
  const started = yield* Deferred.make<void>();
  const block = Effect.andThen(Deferred.succeed(started, undefined), Effect.never);
  let attempts = 0;
  const leaf = query("leaf", () => (++attempts === 1 ? block : Effect.succeed("retry")));
  const root = query("root", (r) => r.get(leaf, ""));
  const fiber = yield* Effect.forkChild(rt.run(root, ""));
  yield* Deferred.await(started);
  const waiter = yield* Effect.forkChild(rt.run(root, ""), { startImmediately: true });
  const other = query("other", () => Effect.never);
  const queued = yield* Effect.forkChild(rt.run(other, ""), { startImmediately: true });
  yield* Fiber.interrupt(fiber);
  const exit = yield* Fiber.await(fiber);
  expect(Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause)).toBe(true);
  expect(cache.entries.size).toBe(0);
  yield* Fiber.interrupt(queued);
  expect((yield* Fiber.join(waiter)).value).toBe("retry");
});

check("scope finalization stops admission and drains in-flight queries", function* () {
  const scope = yield* Scope.make();
  const rt = yield* Scope.provide(runtime(), scope);
  const gate = yield* Deferred.make<string>();
  const started = yield* Deferred.make<void>();
  const signal = Deferred.succeed(started, undefined);
  const q = query("delayed", () => Effect.andThen(signal, Deferred.await(gate)));
  const running = yield* Effect.forkChild(rt.run(q, ""));
  yield* Deferred.await(started);
  const close = Scope.close(scope, Exit.void);
  const closing = yield* Effect.forkChild(close, { startImmediately: true });
  expect(closing.pollUnsafe()).toBeUndefined();
  expect(yield* Effect.flip(rt.run(q, ""))).toBeInstanceOf(K.QueryClosedError);
  yield* Deferred.succeed(gate, "done");
  yield* Fiber.join(closing);
  expect((yield* Fiber.join(running)).value).toBe("done");
});

check("failed and volatile reads cannot cache a fallback or its callers", function* () {
  const cache = new Cache();
  const rt = yield* runtime(cache);
  let source: string | undefined;
  const file = query("file", () => string(source), "input");
  const derived = query("derived", (r) =>
    Effect.catch(r.get(file, ""), () => Effect.succeed("fallback")),
  );
  const report = query("report", (r) => r.get(derived, ""));
  expect((yield* rt.run(report, "")).value).toBe("fallback");
  expect(cache.entries.size).toBe(0);
  source = "fresh";
  expect((yield* rt.run(report, "")).value).toBe("fresh");
  expect(cache.entries.size).toBe(2);
  let calls = 0;
  const task = query("volatile", () => Effect.succeed(String(++calls)));
  task.reusable = () => false;
  expect((yield* rt.run(task, "")).value).toBe("1");
  expect((yield* rt.run(task, "")).value).toBe("2");
  expect((yield* (yield* runtime(cache)).run(task, "")).value).toBe("3");
});

check("fresh results replace competing clearances and record their own reads", function* () {
  const cache = new Cache();
  const rt = yield* runtime(cache);
  const file = query("file", (...[, s]) => Effect.succeed(s), "input");
  const holds = query("review", () => Effect.succeed("holds"));
  const violation = query("review", (r) => r.get(file, "violated"));
  yield* rt.run(holds, "");
  const fresh = (q: Text) => rt.run(q, "", { fresh: true });
  const [first, last] = yield* Effect.all([fresh(holds), fresh(violation)], parallel);
  expect(first.value).toBe("holds");
  expect(last).toMatchObject({ value: "violated", reused: false });
  expect(cache.entries.get(K.queryId(last.root.key))?.deps).toEqual(last.deps);
  expect((yield* rt.run(violation, "")).value).toBe("violated");
});

check("offline spans correlate nested reads, reuse, typed errors and metrics", function* () {
  using fetch = spyOn(globalThis, "fetch").mockResolvedValue(new Response());
  const spans: K.SpanRecord[] = [];
  const onSpan = (s: K.SpanRecord) => spans.push(s);
  const layer = K.makeObservabilityLayer({ serviceName: "tenet", serviceVersion: "1", onSpan });
  const leaf = query("leaf", () => Effect.succeed("ok"), "input");
  const root = query("root", (r) => r.get(leaf, ""));
  const broken = query("broken", () => string(null));
  const before = yield* Metric.value(K.queriesReusedTotal);
  yield* Effect.gen(function* () {
    const rt = yield* runtime();
    yield* rt.run(root, "");
    yield* rt.run(root, "");
    yield* Effect.flip(rt.run(broken, ""));
  }).pipe(Effect.withSpan("check"), Effect.provide(layer));
  expect(fetch).not.toHaveBeenCalled();
  expect((yield* Metric.value(K.queriesReusedTotal)).count).toBe(before.count + 1);
  const [child, parent, warm, error, outer] = spans;
  expect(outer).toMatchObject({ name: "check", parentSpanId: null });
  expect(parent).toMatchObject({ name: "tenet.kernel.query", parentSpanId: outer?.spanId });
  expect(child).toMatchObject({ parentSpanId: parent?.spanId, traceId: outer?.traceId });
  expect(child?.attributes).toMatchObject({
    "query.name": "leaf",
    "query.kind": "input",
    "query.version": 1,
    "query.reused": false,
  });
  expect(warm?.attributes["query.reused"]).toBe(true);
  expect(error).toMatchObject({ status: "error", errorTag: "QueryInvalidError" });
  const decode = Schema.decodeSync(Schema.fromJsonString(K.SpanRecord));
  for (const span of spans) expect(decode(K.encodeSpanLine(span))).toEqual(span);
});
