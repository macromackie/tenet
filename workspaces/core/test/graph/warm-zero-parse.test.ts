import { scoped, committed, fixture, effectTest, write } from "../fixture.ts";
import * as Oxc from "oxc-parser";
import { expect, spyOn, test } from "bun:test";
import { readdirSync, truncateSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Binaries, hints, Fresh } from "../../src/sandbox/installation-inventory.ts";
import { Effect, Tracer } from "effect";
import { openProject, plan } from "../../src/contracts/index.ts";
import { createGraph, makeParseCache, type Graph } from "../../src/graph/index.ts";
import {
  capture,
  DerivedSummaryStore,
  fingerprint,
  type Snapshot,
} from "../../src/snapshot/index.ts";
import { open } from "../../src/storage/sqlite.ts";
import { summaries } from "../../src/storage/summaries.ts";
import { service } from "../../src/storage/runs.ts";
import { budget } from "../check/driver.ts";

import { SummaryFiles } from "./summary-store.ts";

const traverse = Effect.fnUntraced(function* (graph: Graph, paths: readonly string[]) {
  let exports = 0;
  for (const path of paths) {
    const result = yield* graph.operations(path);
    exports += result.value?.exports.length ?? 0;
    yield* graph.metrics(path);
    yield* graph.lifecycle(path);
    yield* graph.typescriptFacts(path);
    yield* graph.automationFacts(path);
  }
  return exports;
});

function parseCounter() {
  let parses = 0;
  const tracer = Tracer.make({
    span(options) {
      if (options.name === "tenet.graph.parse") parses++;
      return Tracer.nativeTracer.span(options);
    },
  });
  return { tracer, count: () => parses };
}

const analyze = Effect.fnUntraced(function* (view: Snapshot, cache: ReturnType<typeof summaries>) {
  const { tracer, count } = parseCounter();
  const syntax = yield* makeParseCache().pipe(
    Effect.provideService(DerivedSummaryStore, cache.store),
  );
  const graph = yield* createGraph(view, syntax);
  const exports = yield* traverse(graph, view.glob("*.ts")).pipe(Effect.withTracer(tracer));
  return { parses: count(), exports };
});

test.concurrent(
  "a disk generation retains every operation and local fact past 8,192 summaries",
  () =>
    scoped(function* () {
      const count = 1640;
      const root = yield* fixture({});
      for (let i = 0; i < count; i++)
        writeFileSync(join(root, i + ".ts"), "export const value = Number(" + i + ");");
      const view = (yield* capture(root, null)).head;
      const db = yield* open(root);
      const cache = summaries(db);
      const cold = yield* analyze(view, cache);
      expect(cold.parses).toBeGreaterThanOrEqual(count);
      expect(cold.exports).toBe(count);
      const lease = yield* service(db, undefined, cache).acquire(
        fingerprint("writer"),
        false,
        budget(60000),
      );
      expect("joined" in lease).toBeFalse();
      const warm = summaries(db);
      expect(yield* analyze(view, warm)).toEqual({ exports: count, parses: 0 });
      expect(warm.hits()).toBeGreaterThan(8192);
      expect(warm.misses()).toEqual({});
    }),
  90000,
);

effectTest(
  "base references, implementations and operation gaps stay warm across head edits",
  function* () {
    const root = yield* committed({
      "a.ts": "export function run() { return import(name); }",
      "b.ts": 'import {run} from "./a"; run()',
    });
    const store = new SummaryFiles(root);
    const query = Effect.fnUntraced(function* () {
      const { tracer, count } = parseCounter();
      const {
        base: { graph },
      } = yield* openProject({ root, base: null }, []).pipe(
        Effect.provideService(DerivedSummaryStore, store),
      );
      const result = yield* Effect.gen(function* () {
        const symbol = (yield* graph.facts("a.ts")).value?.symbols[0];
        if (!symbol) return yield* Effect.die("Missing function");
        return [
          yield* graph.operations("a.ts"),
          yield* graph.operations("b.ts"),
          yield* graph.references(symbol.id),
          yield* graph.implementations(symbol.id),
          yield* graph.automationFacts("a.ts"),
        ];
      }).pipe(Effect.withTracer(tracer));
      return { parses: count(), result };
    });
    const cold = yield* query();
    expect(cold.parses).toBeGreaterThan(0);
    expect(cold.result[0]?.gaps.length).toBeGreaterThan(0);
    write(root, "a.ts", "export function run() {}");
    expect(yield* query()).toEqual({ parses: 0, result: cold.result });
  },
);

effectTest(
  "a failed shard never counts as a hit and records the affected query families",
  function* () {
    const root = yield* fixture({ "one.ts": "export const x = 1" });
    const db = yield* open(root);
    const view = (yield* capture(root, null)).head;
    const cold = summaries(db);
    yield* analyze(view, cold);
    expect(cold.misses()["operations.absent"]).toBe(1);
    const lease = yield* service(db, undefined, cold).acquire(
      fingerprint("writer"),
      false,
      budget(30000),
    );
    if ("joined" in lease) return yield* Effect.die("Expected exclusive writer");
    const dir = join(db.base, "summaries");
    for (const shard of readdirSync(dir)) truncateSync(join(dir, shard), 2);
    const repaired = summaries(db);
    const result = yield* analyze(view, repaired);
    expect(result.parses).toBeGreaterThan(0);
    expect(result.exports).toBe(1);
    expect(repaired.hits()).toBe(0);
    expect(repaired.misses()["operations.corrupt-shard"]).toBe(1);
    expect(repaired.misses()["sites.corrupt-shard"]).toBe(1);
    yield* repaired.flush(lease);
    expect((yield* analyze(view, summaries(db))).parses).toBe(0);
  },
);

effectTest(
  "installation hints are independent of binary read order and bound to every input",
  function* () {
    const root = yield* fixture({});
    const store = new SummaryFiles(root);
    const binary = (path: string) => ({
      path,
      stamp: "stamp",
      digest: "a".repeat(64),
      mode: 0o755,
    });
    const a = binary("tool");
    const b = binary("launcher");
    const load = (paths: (typeof a)[], binding = "mounts", fresh = false) =>
      hints(binding).pipe(
        Effect.provideService(Binaries, paths),
        Effect.provideService(DerivedSummaryStore, store),
        Effect.provideService(Fresh, fresh),
      );
    const cold = yield* load([a, b]);
    if (!cold) return yield* Effect.die("No inventory");
    const key = "b".repeat(64);
    const digest = "d".repeat(64);
    cold.current.set(key, digest);
    yield* cold.save();
    expect((yield* load([b, a]))?.prior.get(key)).toBe(digest);
    expect((yield* load([b, a], "other"))?.prior.size).toBe(0);
    expect((yield* load([b, { ...a, digest }]))?.prior.size).toBe(0);
    expect(yield* load([a, b], "mounts", true)).toBeUndefined();
  },
);

effectTest(
  "reverse adjacency skips full TypeScript extraction and restores without parsing",
  function* () {
    const root = yield* fixture({
      "a.ts": "export function check(x: Error) { if (x.message) return x; }",
      "b.ts": 'import {check} from "./a"; export const run = (e: Error) => check(e);',
    });
    const view = (yield* capture(root, null)).head;
    const spans: string[] = [];
    const tracer = Tracer.make({
      span(options) {
        spans.push(options.name);
        return Tracer.nativeTracer.span(options);
      },
    });
    const query = Effect.fnUntraced(function* () {
      const cache = yield* makeParseCache().pipe(
        Effect.provideService(DerivedSummaryStore, new SummaryFiles(root)),
      );
      const graph = yield* createGraph(view, cache);
      const result = yield* graph.reverse("a.ts").pipe(Effect.withTracer(tracer));
      return { graph, result };
    });
    const cold = yield* query();
    expect(cold.result.value).toEqual(["b.ts"]);
    expect(spans).toContain("tenet.graph.parse");
    expect(spans).not.toContain("tenet.graph.syntax");
    expect(spans).not.toContain("tenet.graph.measure");
    yield* cold.graph.facts("a.ts").pipe(Effect.withTracer(tracer));
    expect(spans).toContain("tenet.graph.measure");
    spans.length = 0;
    expect((yield* query()).result).toEqual(cold.result);
    expect(spans).not.toContain("tenet.graph.parse");
  },
);

effectTest("caller impact survives AST eviction and restores in a new graph", function* () {
  const root = yield* fixture({ "api.ts": "export const value=1, other=2" });
  for (let i = 0; i < 40; i++)
    writeFileSync(
      join(root, i + ".ts"),
      'import {value} from "./api"; export const x=' + i + "+value",
    );
  const view = (yield* capture(root, null)).head;
  const store = new SummaryFiles(root);
  const query = Effect.fnUntraced(function* (fresh = false) {
    const cache = yield* makeParseCache({ fresh }).pipe(
      Effect.provideService(DerivedSummaryStore, store),
    );
    const graph = yield* createGraph(view, cache);
    const impact = (name: string) =>
      graph.closure(["api.ts"], "impact", new Map([["api.ts", new Set([name])]]));
    const { tracer, count } = parseCounter();
    const first = yield* impact("value").pipe(Effect.withTracer(tracer));
    const cold = count();
    const unrelated = yield* impact("other").pipe(Effect.withTracer(tracer));
    expect(unrelated.value.callers).toEqual([]);
    expect(count()).toBe(cold);
    return { first, cold };
  });
  const { first, cold } = yield* query();
  expect(first.value.callers).toHaveLength(40);
  expect(cold).toBeGreaterThan(0);
  expect(yield* query()).toEqual({ first, cold: 0 });
  const fresh = yield* query(true);
  expect(fresh.first).toEqual(first);
  expect(fresh.cold).toBeGreaterThan(0);
});

test("export comparisons and callers restore without hidden Oxc parses across edits", () =>
  scoped(function* () {
    const source = (n: number) => "const sentinel = " + n + "; export const answer = sentinel";
    const root = yield* committed({
      "api.ts": source(1),
      "caller.ts": 'import {answer} from "./api"; export const sentinel = answer',
      "other.ts": "export const sentinel = 42",
    });
    let imports = 0;
    const store = Object.assign(new SummaryFiles(root), {
      observe(family: string) {
        if (family === "imports") imports++;
      },
    });
    const query = Effect.fnUntraced(function* (fresh = false) {
      const project = yield* openProject({ root, base: null, fresh }, []).pipe(
        Effect.provideService(DerivedSummaryStore, store),
      );
      return yield* plan(project);
    });
    write(root, "api.ts", source(2));
    const cold = yield* query();
    expect(cold.attribution?.affected).toEqual(["api.ts", "caller.ts"]);
    store.writes.length = 0;
    const spy = spyOn(Oxc, "parseSync");
    try {
      const calls = () => spy.mock.calls.filter(([, text]) => text.includes("const sentinel ="));
      expect(yield* query()).toEqual(cold);
      expect(calls()).toHaveLength(0);
      expect(store.writes).toEqual([]);
      imports = 0;
      write(root, "api.ts", source(3));
      const next = yield* query();
      expect(imports).toBe(4);
      expect(calls().map(([, text]) => text)).toEqual([source(3)]);
      expect(next).toEqual(yield* query(true));
      spy.mockClear();
      write(root, "api.ts", source(2));
      expect(yield* query()).toEqual(cold);
      expect(calls()).toHaveLength(0);
    } finally {
      spy.mockRestore();
    }
  }));
