import { createGraph, makeParseCache } from "../../src/graph/index.ts";
import { capture } from "../../src/snapshot/index.ts";
import { test, expect, afterEach, beforeEach } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { Effect, type Scope } from "effect";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "tenet-foundation-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));
function write(path: string, text: string | Uint8Array) {
  const name = join(root, path);
  mkdirSync(dirname(name), { recursive: true });
  writeFileSync(name, text);
}
function scenario(name: string, run: () => Effect.fn.Return<void, unknown, Scope.Scope>) {
  test(name, () => Effect.runPromise(Effect.scoped(Effect.gen(run))));
}

scenario(
  "one parse binds independent symbol IDs, roles and positions across paths and views",
  function* () {
    const text = "export const emoji = '😃'; export function run(){ return emoji }";
    for (const path of ["src/mod.ts", "test/mod.ts", "x.tsx", "x.js", "x.d.ts"]) write(path, text);
    const cache = yield* makeParseCache();
    const graph = yield* createGraph((yield* capture(root, null)).head, cache);
    const [a, b] = yield* Effect.all([graph.facts("src/mod.ts"), graph.facts("test/mod.ts")], {
      concurrency: 2,
    });
    expect(cache.size).toBe(1);
    const left = a.value?.symbols[1],
      right = b.value?.symbols[1];
    if (!left || !right) return yield* Effect.die("Missing declarations");
    expect(a.value).toMatchObject({ role: { role: "production" } });
    expect(b.value).toMatchObject({ role: { role: "test" } });
    expect(left.id).not.toBe(right.id);
    expect(left.column).toBe(text.indexOf("function") + 1);
    expect(right.path).toBe("test/mod.ts");
    for (const path of ["x.tsx", "x.js", "x.d.ts"]) yield* graph.metrics(path);
    expect(cache.size).toBe(4);
    write("other.ts", text);
    const next = yield* createGraph((yield* capture(root, null)).head, cache);
    expect((yield* next.facts("other.ts")).value).toMatchObject({ path: "other.ts" });
    expect(cache.size).toBe(4);
    expect(yield* Effect.flip(graph.source("../invalid"))).toMatchObject({
      _tag: "GraphInvalidError",
    });
  },
);

scenario(
  "literal search returns every frozen occurrence after 1,000 and local sizes survive a missing import",
  function* () {
    write("a.ts", "import './generated/out';\nexport function name(){\n return 1\n}\n");
    write("log", "needle\n".repeat(1023));
    const graph = yield* createGraph((yield* capture(root, null)).head, yield* makeParseCache());
    write("log", "changed");
    expect((yield* graph.search("needle")).value.at(-1)).toEqual({
      path: "log",
      line: 1023,
      column: 1,
    });
    expect((yield* graph.search("missing")).value).toEqual([]);
    expect((yield* graph.metrics("a.ts")).value?.symbols[0]?.lines).toBe(3);
    expect((yield* graph.metrics("a.ts")).gaps).toEqual([]);
    expect((yield* graph.linked("a.ts")).gaps.length).toBeGreaterThan(0);
    expect((yield* graph.closure(["a.ts"])).value.candidates).toContain("generated/out.ts");
  },
);

scenario(
  "metrics count physical source lines and inclusive function spans at both ceilings",
  function* () {
    for (const extra of [0, 1])
      write(
        "limit" + extra + ".ts",
        "export function run(){\n" +
          "  // body\n".repeat(48 + extra) +
          "}\n" +
          "// outside\n".repeat(250),
      );
    const graph = yield* createGraph((yield* capture(root, null)).head, yield* makeParseCache());
    for (const extra of [0, 1]) {
      const metrics = yield* graph.metrics("limit" + extra + ".ts");
      expect(metrics.value?.lines).toBe(300 + extra);
      expect(metrics.value?.symbols[0]?.lines).toBe(50 + extra);
    }
  },
);
