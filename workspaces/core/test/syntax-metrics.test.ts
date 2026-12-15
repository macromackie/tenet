import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { Effect, type Scope } from "effect";
import * as C from "../src/contracts/index.ts";
import { seal } from "../src/evidence/index.ts";
import { execute, SandboxLive } from "../src/mechanical/index.ts";
import { analyzers, standards } from "../src/packs/index.ts";

function scenario(name: string, run: () => Effect.fn.Return<void, unknown, Scope.Scope>) {
  test(name, () => Effect.runPromise(Effect.scoped(Effect.gen(run))));
}

const config = 'version=1\n[pack]\nuse=["universal@1","typescript@1"]\n[policy]\nprofile="strict"';
const inspect = Effect.fnUntraced(function* (files: Record<string, string>) {
  const overlay = Object.entries({ "tenet.toml": config, ...files }).map(([path, text]) => ({
    path,
    text,
  }));
  const root = resolve(import.meta.dir, "../../../.contracts/product");
  const project = yield* C.openProject(
    { root, overlay, base: null, headOnly: true, cache: null },
    standards,
  );
  const { head } = project;
  const get: C.Analysis["read"]["get"] = (q, path) =>
    Effect.map(head.runtime.run(q, path), (t) => t.value);
  const inventory = yield* C.compile(project, "all", "mechanical");
  const items = inventory.items.filter(
    (i) => i.cell === "head/head" && i.clause.endsWith("-ceiling"),
  );
  const check = (item: C.Obligation) => analyzers.inspect({ ...head, read: { get } }, item);
  return { get, graph: head.graph, items, check };
});

scenario(
  "one absent generated import and late loading leave every measured obligation decidable",
  function* () {
    const path = "routes.ts";
    const functions = Array.from(Array(60).keys(), (i) => "export function route" + i + "(){}");
    const code = [
      "import './routeTree.gen.ts';",
      "export function load(path:string){",
      "return import(path);",
      "}",
      ...functions,
    ].join("\n");
    const { get, graph, items, check } = yield* inspect({ [path]: code });
    expect(items).toHaveLength(62);
    expect(items.some((i) => i.scope === "discovery")).toBe(false);
    for (const item of items) expect(yield* check(item)).toMatchObject({ gap: null, failures: [] });
    const metrics = yield* get(graph.metrics, path);
    expect(metrics.value?.symbols[0]).toMatchObject({ name: "load", lines: 3 });
    expect(metrics.gaps).toEqual([]);
    const imports = yield* get(graph.imports, path);
    expect(new Set(imports.issues?.map((i) => i.kind))).toEqual(
      new Set(["generated_input", "dynamic_import"]),
    );
    expect((yield* get(graph.runtimeComponents, ".")).issues).toEqual(imports.issues);
    const operations = yield* get(graph.operations, path);
    expect(operations.issues).toEqual(imports.issues);
    expect(operations.value?.operations.some((op) => op.kind === "dynamic-import")).toBe(true);
  },
);

scenario(
  "parse errors leave function discovery unverified while the physical file still fails",
  function* () {
    const { items, check } = yield* inspect({
      "bad.ts": "export function (\n" + "// line\n".repeat(300),
    });
    const discovery = items.find((i) => i.scope === "discovery");
    const file = items.find((i) => i.scope === "file");
    if (!discovery || !file) throw Error("Expected discovery and file evidence");
    expect((yield* check(discovery)).gap).toContain("Oxc:");
    const result = yield* check(file);
    expect(result.gap).toBeNull();
    expect(result.failures[0]?.line).toBe(301);
    expect(result.support).toMatchObject({
      role: "production",
      role_reason: "Production source",
      ceiling: { actual: 301, allowed: 300 },
    });
  },
);

scenario("callback identity and JSX line attribution survive unrelated edits", function* () {
  const path = "app.tsx";
  const body =
    "export function createRouter(){\nreturn routes.map(x => (\n<>\n" +
    "<p>{x}</p>\n".repeat(50) +
    "</>\n));\n}";
  const before = yield* inspect({ [path]: body });
  const after = yield* inspect({ [path]: "const other = () => 1;\n\n" + body });
  const fn = (yield* before.get(before.graph.metrics, path)).value?.symbols.at(-1);
  const next = (yield* after.get(after.graph.metrics, path)).value?.symbols.at(-1);
  expect(fn?.name).toBe("createRouter → routes.map callback");
  expect(fn?.semanticKey).toContain("routes.map");
  expect(fn?.semanticKey).not.toContain("→");
  expect(next).toMatchObject({ semanticKey: fn?.semanticKey, id: fn?.id, line: 4 });
  const item = after.items.find((i) => i.subject === next?.id);
  if (!item) throw Error("Missing callback");
  const result = yield* after.check(item);
  expect(result.support).toMatchObject({ lines: 54, markupLines: 52 });
  expect(result.failures[0]?.guidance).toContain("JSX");
});

scenario(
  "explicit role assignments take priority over path conventions in both directions",
  function* () {
    const testPath = "packages/testing/suite.ts";
    const force = "testing/release.ts";
    const source = "export function run(){\n" + "// work\n".repeat(49) + "}";
    const { items, check, get, graph } = yield* inspect({
      "tenet.toml": config + '\n[roles]\ntest=["app/check.ts"]\nproduction=["testing/release.ts"]',
      [testPath]: source,
      [force]: source,
      "app/check.ts": source,
    });
    expect((yield* get(graph.role, testPath)).value).toMatchObject({
      role: "test",
      source: "path",
    });
    expect(new Set(items.map((i) => i.target))).toEqual(new Set([force]));
    const item = items.find((i) => i.scope === "symbol");
    if (!item) throw Error("Missing explicit production obligation");
    const result = yield* check(item);
    expect(result.failures).toHaveLength(1);
    expect(result.support).toMatchObject({
      role: "production",
      role_reason: expect.stringContaining("Explicit"),
    });
  },
);

scenario(
  "ratcheted evidence distinguishes existing debt from new, growing and unknown history",
  function* () {
    const { items, check } = yield* inspect({
      "a.ts": "export function f(){\n" + "// work\n".repeat(58) + "}",
    });
    const item = items.find((i) => i.scope === "symbol");
    if (!item) throw Error("Missing function");
    const measure = (base: number | null | undefined) =>
      C.calculateRatchet({
        seed: 80,
        base,
        actual: 60,
        nominal: 50,
        role: "production",
        role_reason: "Production source",
        authority: "design#size",
      });
    const debt = yield* check({ ...item, ratchet: measure(65) });
    expect(debt).toMatchObject({
      gap: null,
      failures: [],
      support: {
        outcome: "debt",
        ceiling: { actual: 60, allowed: 65 },
        advisory: expect.stringContaining("10 lines"),
      },
    });
    for (const base of [null, 59]) {
      const result = yield* check({ ...item, ratchet: measure(base) });
      expect(result.failures[0]?.expected).toContain(String(base ?? 50));
    }
    expect((yield* check({ ...item, ratchet: measure(undefined) })).gap).toBeTruthy();
  },
);

scenario(
  "different import sites report one missing generated input across graph projections",
  function* () {
    const { get, graph } = yield* inspect({
      "app/router.ts": "import './routeTree.gen.ts';",
      "app/dev/index.ts": "import '../routeTree.gen.ts';",
    });
    const root = yield* get(graph.imports, "app/router.ts");
    expect(root.issues).toMatchObject([{ path: "app/routeTree.gen.ts", kind: "generated_input" }]);
    for (const result of [
      yield* get(graph.reverse, "app/router.ts"),
      yield* get(graph.components, "app"),
      yield* get(graph.runtimeComponents, "."),
      yield* get(graph.imports, "app/dev/index.ts"),
    ]) {
      expect(result.issues).toEqual(root.issues);
      expect(result.gaps).toHaveLength(1);
    }
  },
);

const browser = "ws/packages/browser/app";
const shared = "ws/packages/shared/api";
const lanes = ["packages/browser/*", "packages/shared/*"];
const workspace = Effect.fnUntraced(function* (
  pattern: string,
  extra: Record<string, string> = {},
) {
  const files = {
    "tenet.toml": config.replace(',"typescript@1"', ""),
    "ws/package.json": JSON.stringify({ private: true, workspaces: [pattern, ...lanes] }),
    "ws/.contracts/design/CONTRACT.md": `---
id: design
owner: team
kind: boundary
governs: ["**/*"]
topology: dependencies.json
---
## Layers {#layers}
Check the workspace package map.`,
    "ws/dependencies.json": JSON.stringify({
      api: { layer: 1, lane: "shared" },
      app: { layer: 2, lane: "browser" },
    }),
    [shared + "/package.json"]: '{"name":"api","exports":"./index.ts"}',
    [shared + "/index.ts"]: "export const value=1",
    [browser + "/package.json"]: '{"name":"app","dependencies":{"api":"workspace:*"}}',
    [browser + "/index.ts"]: "import 'api'",
    ...extra,
  };
  const overlay = Object.entries(files).map(([path, text]) => ({ path, text }));
  const root = resolve(import.meta.dir, "../../../.contracts/product");
  const project = yield* C.openPreview({ root, overlay }, standards);
  const inventory = yield* C.compile(project, "all", "mechanical");
  const { results } = yield* execute({
    project,
    inventory,
    analyzers,
    limits: { ms: 1000, bytes: 4096, memory: 512 * 1024 ** 2, processes: 4, scratch: 1024 ** 2 },
    emit: () => Effect.void,
  }).pipe(Effect.provide(SandboxLive));
  const { report } = yield* seal("R1", inventory, results, { total_ms: 1 }, "finished");
  if (report.schema !== "tenet.check/2") throw Error("Missing causes");
  const { graph, runtime } = project.head;
  const packages = (yield* runtime.run(graph.packages, ".")).value;
  const dag = results.find((r) => "proof" in r && r.proof.obligation.clause.endsWith("module-dag"));
  const support = dag && "proof" in dag ? dag.proof.trace.value.support : null;
  return { report, packages, support };
});

scenario("empty lane globs preserve complete package topology and issue one warning", function* () {
  const { report, support } = yield* workspace("packages/*");
  expect(report.advisories).toMatchObject([
    {
      kind: "empty_workspace_glob",
      subject: "ws/package.json",
      message: expect.stringContaining("packages/*"),
    },
  ]);
  expect(report.coverage).toMatchObject({ unverified: 0, violated: 0 });
  expect(report.complete).toBeTrue();
  expect(support).toMatchObject({
    packages: ["api", "app"],
    warnings: [{ kind: "empty_workspace_glob", path: "ws/package.json", pattern: "packages/*" }],
  });
});

scenario("package discovery failures keep their manifest identity across importers", function* () {
  const { report, packages } = yield* workspace("packages/missing-pkg", {
    [browser + "/test.ts"]: "import 'api'",
  });
  expect(packages.gaps.join()).toContain("missing workspace member packages/missing-pkg");
  const [issue] = packages.issues ?? [];
  expect(issue?.path).toBe("ws/package.json");
  expect(report.causes).toMatchObject([{ id: issue?.id, kind: "ownership", count: 2 }]);
});

scenario("a missing literal leaves ownership uncertain only under that member", function* () {
  const patterns = ["unused/?", "unused/{a,b}", "unused/?", "missing", "!excluded/*"];
  const { graph, get } = yield* inspect({
    "package.json": JSON.stringify({ workspaces: patterns }),
    "other/package.json": '{"name":"other"}',
  });
  const packages = yield* get(graph.packages, ".");
  expect(packages.warnings?.map((w) => w.pattern)).toEqual(["unused/?", "unused/{a,b}"]);
  expect((yield* get(graph.owner, "other/index.ts")).gaps).toEqual([]);
  expect((yield* get(graph.owner, "missing/index.ts")).issues).toEqual(packages.issues);
});

scenario(
  "the DAG and cycle checks share the import site's cause even with a violation",
  function* () {
    const { report, support } = yield* workspace("packages/shared/api", {
      [browser + "/load.ts"]: "export const load = (path: string) => import(path)",
      [browser + "/bad.ts"]: "import '../../shared/api/index.ts'",
    });
    expect(report.coverage).toMatchObject({ violated: 1, unverified: 1 });
    expect(report.causes).toMatchObject([{ kind: "dynamic_import", count: 2 }]);
    expect(support).toMatchObject({ issues: [{ id: report.causes[0]?.id }] });
  },
);

scenario("argv-selected bundles stay unresolved", function* () {
  const source =
    "export const dir = process.argv[2]; const target = join(dir,'tools/release.mjs'); import(pathToFileURL(target).href);";
  const { get, graph } = yield* inspect({ "bundle.ts": source, "tools/release.mjs": "export {}" });
  const result = yield* get(graph.imports, "bundle.ts");
  expect(result.issues).toMatchObject([{ kind: "dynamic_import", origin: "argv_bundle" }]);
  expect(result.value).toEqual([]);
});
