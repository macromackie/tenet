import { fixture, effectTest, write } from "../fixture.ts";
import { expect } from "bun:test";
import assert from "node:assert/strict";
import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Effect, Layer } from "effect";
import { createGraph, makeParseCache, type Graph } from "../../src/graph/index.ts";
import {
  capture,
  DerivedSummaryStore,
  type DerivedSummaryStoreShape,
  fingerprint,
  hashBytes,
  SnapshotInvalidError,
} from "../../src/snapshot/index.ts";

import { SummaryFiles } from "./summary-store.ts";

const open = Effect.fnUntraced(function* (
  root: string,
  store?: DerivedSummaryStoreShape,
  fresh = false,
) {
  const make = makeParseCache({ fresh });
  const cache = yield* store
    ? make.pipe(Effect.provide(Layer.succeed(DerivedSummaryStore, store)))
    : make;
  const calls: string[] = [];
  const graph = yield* createGraph((yield* capture(root, null)).head, {
    ...cache,
    parse: (...args) => {
      calls.push(args[0]);
      return cache.parse(...args);
    },
  });
  return { graph, calls };
});

const audit = Effect.fnUntraced(function* (graph: Graph) {
  return {
    facts: yield* graph.facts("app.ts"),
    linked: yield* graph.linked("app.ts"),
    metrics: yield* graph.metrics("app.ts"),
    lifecycle: yield* graph.lifecycle("app.ts"),
    typescript: yield* graph.typescriptFacts("app.ts"),
    automation: yield* graph.automationFacts("app.ts"),
    tests: yield* graph.testFacts("app.test.ts"),
    callers: yield* graph.reverse("policy.ts"),
    invalid: yield* graph.facts("broken.ts"),
    python: yield* graph.facts("worker.py"),
    rust: yield* graph.facts("main.rs"),
  };
});

effectTest(
  "a new graph restores immutable facts, failure provenance and parse gaps without parsing",
  function* () {
    const root = yield* fixture({
      "app.ts": `import {match} from "./policy";
      export function check(e: Error) { if (match(e.message)) return e as Error }
      const load = (name: string) => import(name);`,
      "policy.ts": 'export function match(s: string) { return s.startsWith("archived") }',
      "app.test.ts": 'import {test,expect} from "bun:test"; test("ok",()=>expect(1).toBe(1));',
      "broken.ts": "export const = ;",
      "worker.py": "def f(x):\n    return x\n",
      "main.rs": "pub fn f() {}",
    });
    const cold = yield* open(root, new SummaryFiles(root));
    const expected = yield* audit(cold.graph);
    expect(cold.calls).toContain("app.ts");
    expect(expected.invalid.gaps.length).toBeGreaterThan(0);
    expect(expected.linked.issues.map((i) => i.kind)).toContain("dynamic_import");
    expect(expected.typescript.value?.failureDispatches).toMatchObject([{ path: "policy.ts" }]);
    const store = new SummaryFiles(root);
    const warm = yield* open(root, store);
    const actual = yield* audit(warm.graph);
    expect(JSON.stringify(actual)).toBe(JSON.stringify(expected));
    expect(Object.isFrozen(actual.typescript.value?.assertions[0])).toBeTrue();
    expect(warm.calls).toEqual([]);
    expect(store.writes).toEqual([]);

    write(root, "policy.ts", "export function match(s: string) { return s.length > 5 }");
    const next = yield* open(root, store);
    const changed = yield* next.graph.typescriptFacts("app.ts");
    expect(changed.value?.failureDispatches).toEqual([]);
    expect(changed).toEqual(yield* (yield* open(root)).graph.typescriptFacts("app.ts"));
  },
);

effectTest(
  "metrics cannot answer full syntax and an unrelated edit only reparses the edited file",
  function* () {
    const root = yield* fixture({ "a.ts": 'import "./b";', "b.ts": "export const b = 1;" });
    const store = new SummaryFiles(root);
    const metrics = yield* open(root, store);
    yield* metrics.graph.metrics("a.ts");
    const full = yield* open(root, store);
    expect((yield* full.graph.linked("a.ts")).value?.imports[0]?.to).toBe("b.ts");
    expect(full.calls).toEqual(["a.ts"]);
    yield* full.graph.facts("b.ts");

    write(root, "b.ts", "export const b = 2;");
    const edited = yield* open(root, store);
    yield* edited.graph.linked("a.ts");
    yield* edited.graph.facts("b.ts");
    expect(edited.calls).toEqual(["b.ts"]);
    chmodSync(join(root, "a.ts"), 0o644);
    const mode = yield* open(root, store);
    yield* mode.graph.facts("a.ts");
    expect(mode.calls).toEqual(["a.ts"]);
  },
);

effectTest(
  "reverse, cycle and cohesion queries restore whole indexes with their gaps",
  function* () {
    const root = yield* fixture({
      "sync.a.ts": 'import "./sync.b"',
      "sync.b.ts": 'import "./sync.a"',
      "other.ts": 'import "./missing"',
    });
    const query = Effect.fnUntraced(function* (graph: Graph) {
      return {
        callers: yield* graph.reverse("sync.a.ts"),
        cycles: yield* graph.runtimeComponents("."),
        cohesion: yield* graph.cohesion("."),
      };
    });
    const cold = yield* query((yield* open(root, new SummaryFiles(root))).graph);
    expect(cold.callers.value).toEqual(["sync.b.ts"]);
    expect(cold.cycles.value).toEqual([["sync.a.ts", "sync.b.ts"]]);
    expect(cold.cohesion.value[0]?.members).toEqual(["sync.a.ts", "sync.b.ts"]);
    expect(cold.cohesion.gaps.length).toBeGreaterThan(0);
    const store = new SummaryFiles(root);
    const warm = yield* open(root, store);
    expect(JSON.stringify(yield* query(warm.graph))).toBe(JSON.stringify(cold));
    expect(warm.calls).toEqual([]);
    expect(store.reads.map((r) => r.schema)).toEqual(["tenet.analysis/1", "tenet.analysis/1"]);
    expect(store.writes).toEqual([]);
  },
);

effectTest(
  "corrupt, substituted and schema-invalid bytes are recomputed and repaired",
  function* () {
    const root = yield* fixture({ "a.ts": "export const a = 1;", "b.ts": "export const b = 2;" });
    const store = new SummaryFiles(root);
    const cold = yield* open(root, store);
    const expected = yield* cold.graph.facts("a.ts");
    yield* cold.graph.facts("b.ts");
    const [first, second] = store.writes;
    assert(first && second);
    const path = store.file(first);
    const original = readFileSync(path);
    const body = original.subarray(first.key.length).toString();
    const invalid = Buffer.from(body.replace('"lines":1', '"lines":2,"unknown":true'));
    const sealed = Buffer.concat([Buffer.from(fingerprint([first, hashBytes(invalid)])), invalid]);
    const altered = Buffer.from(original.toString().replace('"lines":1', '"lines":2'));
    const version = { ...first, schema: "tenet.syntax/2" };
    const other = fingerprint([version, hashBytes(Buffer.from(body))]);
    const swapped = readFileSync(store.file(second));
    for (const bytes of [altered, swapped, sealed, Buffer.from(other + body), Buffer.of(255)]) {
      writeFileSync(path, bytes);
      const recovered = yield* open(root, store);
      expect(yield* recovered.graph.facts("a.ts")).toEqual(expected);
      expect(recovered.calls).toEqual(["a.ts"]);
      expect(readFileSync(path)).toEqual(original);
    }
  },
);

effectTest("fresh, unavailable and absent stores preserve the uncached result", function* () {
  const root = yield* fixture({ "a.ts": "export const a = 1;" });
  const store = new SummaryFiles(root);
  const expected = yield* (yield* open(root, store)).graph.facts("a.ts");
  const bypass = new SummaryFiles(root);
  const fail = () => Effect.fail(new SnapshotInvalidError({ message: "unavailable" }));
  for (const reader of [
    open(root),
    open(root, bypass, true),
    open(root, { read: fail, write: fail }),
  ]) {
    const { graph, calls } = yield* reader;
    expect(yield* graph.facts("a.ts")).toEqual(expected);
    expect(calls).toEqual(["a.ts"]);
  }
  expect([...bypass.reads, ...bypass.writes]).toEqual([]);
});
