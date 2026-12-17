import { expect, test } from "bun:test";
import { readdirSync, truncateSync } from "node:fs";
import { join } from "node:path";
import { Binaries, hints, Fresh } from "../../src/sandbox/installation-inventory.ts";
import { Effect, Tracer } from "effect";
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
import { fixture, scenario, write } from "../tools/probe.ts";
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

const analyze = Effect.fnUntraced(function* (view: Snapshot, cache: ReturnType<typeof summaries>) {
  let parses = 0;
  const tracer = Tracer.make({
    span(options) {
      if (options.name === "tenet.graph.parse") parses++;
      return Tracer.nativeTracer.span(options);
    },
  });
  const syntax = yield* makeParseCache().pipe(
    Effect.provideService(DerivedSummaryStore, cache.store),
  );
  const graph = yield* createGraph(view, syntax);
  const exports = yield* traverse(graph, view.glob("*.ts")).pipe(Effect.withTracer(tracer));
  return { parses, exports };
});

test(
  "a disk generation retains every operation and local fact past 8,192 summaries",
  () =>
    Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const count = 2231;
          const root = yield* fixture({});
          for (let i = 0; i < count; i++)
            write(root, i + ".ts", "export const value = Number(" + i + ");");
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
      ),
    ),
  90000,
);

scenario(
  "symbol references, implementations and operation gaps survive an independent graph",
  function* () {
    const root = yield* fixture({
      "a.ts": "export function run() { return import(name); }",
      "b.ts": 'import {run} from "./a"; run()',
    });
    const view = (yield* capture(root, null)).head;
    const query = Effect.fnUntraced(function* () {
      const cache = yield* makeParseCache().pipe(
        Effect.provideService(DerivedSummaryStore, new SummaryFiles(root)),
      );
      const parsed: string[] = [];
      const graph = yield* createGraph(view, {
        ...cache,
        parse: (...args) => {
          parsed.push(args[0]);
          return cache.parse(...args);
        },
      });
      const symbol = (yield* graph.facts("a.ts")).value?.symbols[0];
      if (!symbol) throw Error("Missing function");
      return {
        parsed,
        result: [
          yield* graph.operations("a.ts"),
          yield* graph.operations("b.ts"),
          yield* graph.references(symbol.id),
          yield* graph.implementations(symbol.id),
        ],
      };
    });
    const cold = yield* query();
    expect(cold.parsed.length).toBeGreaterThan(0);
    expect(cold.result[0]?.gaps.length).toBeGreaterThan(0);
    expect(yield* query()).toEqual({ parsed: [], result: cold.result });
  },
);

scenario(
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
    if ("joined" in lease) throw Error("Expected exclusive writer");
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

scenario(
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
    if (!cold) throw Error("No inventory");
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
