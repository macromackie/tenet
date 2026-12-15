import { expect, test } from "bun:test";
import { Effect, Exit, Fiber, type Scope } from "effect";
import { createGraph, type Graph } from "../src/graph/index.ts";
import * as K from "../src/kernel/index.ts";
import { capture, overlay, type Revision } from "../src/snapshot/index.ts";

const { base } = await Effect.runPromise(capture(import.meta.dir, null));
function check(name: string, body: () => Effect.fn.Return<void, unknown, Scope.Scope>) {
  test(name, () => {
    revision = { base, head: base, changes: [] };
    memos.clear();
    return Effect.runPromise(Effect.scoped(Effect.gen(body)));
  });
}
let revision: Revision;
let rt: K.QueryRuntime;
let graph: Graph;
const memos = new Map<K.Digest, K.Memo>();
const cache: K.PersistenceAdapter = {
  load: (id) => Effect.sync(() => memos.get(id)),
  replace: (id, memo) => Effect.sync(() => void memos.set(id, memo)),
  dependents: () => Effect.succeed([]),
};
function* edit(files: Record<string, string | null>, store: K.PersistenceAdapter | null = cache) {
  rt = yield* K.createRuntime(store, 1);
  const changes = Object.entries(files).map(([path, text]) => ({ path, text }));
  revision = yield* overlay(revision, changes);
  graph = yield* createGraph(revision.head, rt);
}
function* get<T extends K.Json, E>(q: K.Query<string, T, E>, key: string) {
  return (yield* rt.run(q, key)).value;
}
check("Oxc keeps source coordinates, export visibility and every import form", function* () {
  yield* edit({
    "a.ts": `import { readFile } from "node:fs";
import type { Api } from "@app/model";
export type { Api } from "./src/model.js";
export const lazy = () => import("./dir");
const load = require("bun:sqlite");
export class Client implements Api {
  run() {
    return process.pid;
  }
}
function local() {} import(name); require(name);`,
    "src/model.ts": "export interface Api {}",
    "dir/index.ts": "export default 1",
    "tsconfig.json": '{"compilerOptions":{"baseUrl":".","paths":{"@app/*":["src/*"]}}}',
  });
  const { value, gaps } = yield* get(graph.linked, "a.ts");
  expect(value?.symbols.map((s) => [s.name, s.exported, s.lines])).toEqual([
    ["lazy", true, 1],
    ["load", false, 1],
    ["Client", true, 5],
    ["run", true, 3],
    ["local", false, 1],
  ]);
  expect(value?.symbols[3]).toMatchObject({ line: 7, column: 3, shape: "method" });
  expect(value?.effects).toEqual(["dynamic-import", "fs", "process", "sqlite"]);
  expect(value?.imports.map((e) => [e.kind, e.typeOnly, e.erased, e.to, e.external])).toEqual([
    ["static", false, false, null, true],
    ["static", true, true, "src/model.ts", false],
    ["reexport", true, true, "src/model.ts", false],
    ["dynamic", false, false, "dir/index.ts", false],
    ["require", false, false, null, true],
  ]);
  expect(gaps.join(" ")).toMatch(/non-literal import.*non-literal require/);
});
check("Incomplete source evidence survives empty graph results", function* () {
  yield* edit({
    "bad.ts": "function (",
    "missing.ts": "import './absent'",
    "a.ts": "function enable(on: boolean) {}",
    "caller.ts": "enable(true)",
  });
  const [edge] = (yield* get(graph.imports, "missing.ts")).value;
  expect(edge).toMatchObject({ external: false, to: null });
  for (const result of [
    yield* get(graph.runtimeComponents, "."),
    yield* get(graph.reverse, "a.ts"),
    yield* get(graph.references, "a.ts#enable"),
    yield* get(graph.implementations, "a.ts#enable"),
    yield* get(graph.components, "."),
  ]) {
    expect(result.gaps.join()).toContain("absent");
    expect(result.gaps.join()).toMatch(/bad\.ts.*Oxc/u);
    expect(result.gaps.join()).toContain("Global script scope in caller.ts");
  }
  yield* edit({ "tsconfig.json": '{"compilerOptions":{"moduleDetection":"force"}}' });
  expect((yield* get(graph.facts, "a.ts")).gaps).toEqual([]);
});
check("File, manifest and configuration absences revalidate independently", function* () {
  const future = "p/src/new.ts";
  yield* edit({
    "package.json": '{"name":"root"}',
    "p/main.ts": "import './util'; import 'alias'",
    "stable.ts": "export const n=1",
  });
  expect((yield* get(graph.owner, future)).value?.id).toBe("root");
  expect((yield* get(graph.imports, "p/main.ts")).gaps).toHaveLength(1);
  yield* rt.run(graph.facts, "stable.ts");
  yield* edit({ "p/util.ts": "" });
  expect((yield* get(graph.imports, "p/main.ts")).value[0]?.to).toBe("p/util.ts");
  yield* edit({ "p/tsconfig.json": '{"compilerOptions":{"paths":{"alias":["./util"]}}}' });
  expect((yield* get(graph.imports, "p/main.ts")).value[1]?.to).toBe("p/util.ts");
  yield* edit({ "p/package.json": '{"name":"nested"}' });
  expect((yield* get(graph.owner, future)).value?.id).toBe("nested");
  const { value, gaps } = yield* get(graph.imports, "p/main.ts");
  expect(value.map((e) => e.to)).toEqual(["p/util.ts", "p/util.ts"]);
  expect(gaps).toEqual([]);
  expect((yield* rt.run(graph.facts, "stable.ts")).reused).toBe(true);
});
check("The first implementation invalidates an empty search", function* () {
  yield* edit({
    "api.ts": "export interface Api {}",
    "other.ts": "export {}; interface Api {} class Other implements Api {}",
  });
  const id = "api.ts#Api";
  expect(yield* get(graph.implementations, id)).toEqual({ value: [], gaps: [] });
  expect((yield* get(graph.search, "Worker")).value).toEqual([]);
  yield* edit({
    "barrel.ts": "import type {Api} from './api'; export type {Api};",
    "impl.ts": "import {Api as P} from './barrel'\nexport class Worker implements P {}\nlet p: P;",
    "user.ts": "import './api'; import './api'",
  });
  expect((yield* get(graph.reverse, "api.ts")).value).toEqual(["barrel.ts", "user.ts"]);
  const impl = yield* get(graph.implementations, id);
  expect(impl.value.map((s) => s.id)).toEqual(["impl.ts#Worker"]);
  const refs = (yield* get(graph.references, id)).value;
  expect(refs).toContainEqual({ path: "impl.ts", line: 3, column: 8 });
  const hits = yield* get(graph.search, "Worker");
  expect(hits.value).toEqual([{ path: "impl.ts", line: 2, column: 14 }]);
  yield* edit({ "barrel.ts": "export * as ns from './api'" });
  expect((yield* get(graph.implementations, id)).gaps).not.toBeEmpty();
});
check("Tarjan partitions the requested tree and splits a cycle on deletion", function* () {
  yield* edit({
    "src/a.ts": "import './b'",
    "src/b.ts": "import './a'; import './c'",
    "src/c.ts": "import './d'",
    "src/d.ts": "import './e'",
    "src/e.ts": "import './c'",
    "src/leaf.ts": "export {}",
    "src2/other.ts": "",
  });
  expect(yield* get(graph.components, "src")).toEqual({
    value: [["src/a.ts", "src/b.ts"], ["src/c.ts", "src/d.ts", "src/e.ts"], ["src/leaf.ts"]],
    gaps: [],
  });
  yield* edit({ "src/e.ts": null });
  const warm = yield* get(graph.components, "src");
  const pair = ["src/a.ts", "src/b.ts"];
  expect(warm.value).toEqual([pair, ["src/c.ts"], ["src/d.ts"], ["src/leaf.ts"]]);
  expect(warm.gaps).toHaveLength(1);
  yield* edit({}, null);
  expect(yield* get(graph.components, "src")).toEqual(warm);
});
check("Python respects indentation, imports and dynamic loading gaps", function* () {
  yield* edit({
    "pyproject.toml": '[project]\nname="app"\ndependencies=["requests>=2"]',
    "app/base.py": "class Base:\n    pass",
    "app/user.py": `from .base import Base
import app.base, requests
class Worker(Base):
    async def run(self):
        return open('file')
def _local(): pass  # def fake(): pass
importlib.import_module(key); __import__('x'); exec(code); eval(code)`,
  });
  const { value, gaps } = yield* get(graph.linked, "app/user.py");
  expect(value?.symbols.map((s) => [s.name, s.lines, s.exported])).toEqual([
    ["Worker", 3, true],
    ["run", 2, true],
    ["_local", 1, false],
  ]);
  expect(value?.effects).toContain("fs");
  expect(value?.imports.map((e) => e.to)).toEqual(["app/base.py", "app/base.py", null]);
  expect(value?.imports[2]?.external).toBe(true);
  expect(gaps).toHaveLength(4);
  expect((yield* get(graph.implementations, "app/base.py#Base")).value[0]?.name).toBe("Worker");
  expect((yield* get(graph.owner, "app/user.py")).value?.dependencies).toEqual(["requests"]);
});
check("Rust module paths and impl blocks survive strings, comments and macros", function* () {
  yield* edit({
    "Cargo.toml": '[workspace]\nmembers=["crates/*"]',
    "crates/app/Cargo.toml": '[package]\nname="app"\n[dependencies]\nserde="1"',
    "crates/app/src/lib.rs": "pub mod api;\nmod workers;\nextern crate serde;",
    "crates/app/src/api.rs": "pub trait Run {}\npub enum Mode { Fast }\npub type Id=u32;",
    "crates/app/src/workers/helper.rs": "pub const N:u32=1;",
    "crates/app/src/workers.rs": `use crate::api::Run; use super::api::Id; use self::helper::N;
pub struct Worker;
impl Run for Worker {
  fn run() { println!("}"); } // }
}
mod helper; include!("generated.rs"); make_mod!(hidden);`,
  });
  const path = "crates/app/src/workers.rs";
  const { value, gaps } = yield* get(graph.linked, path);
  expect(value?.symbols.map((s) => [s.shape, s.lines, s.exported])).toEqual([
    ["struct", 1, true],
    ["impl", 3, false],
    ["fn", 1, false],
    ["mod", 1, false],
  ]);
  expect(gaps).toHaveLength(2);
  const api = "crates/app/src/api.rs";
  const helper = "crates/app/src/workers/helper.rs";
  expect(value?.imports.map((e) => e.to)).toEqual([api, api, helper, helper]);
  const lib = yield* get(graph.imports, "crates/app/src/lib.rs");
  expect(lib.value.map((e) => e.to)).toEqual([api, path, null]);
  expect(lib.gaps).toEqual([]);
  expect((yield* get(graph.implementations, api + "#Run")).value[0]?.name).toBe("Worker");
  expect((yield* get(graph.owner, path)).value?.dependencies).toEqual(["serde"]);
});
check("Workspace subpaths and aliases follow manifest changes", function* () {
  yield* edit({
    "package.json": '{"workspaces":["packages/*"]}',
    "packages/lib/package.json":
      '{"name":"@app/lib","exports":{".":"./index.js","./*":"./src/*.js"}}',
    "packages/lib/index.ts": "export {Middle as Parent} from './middle';",
    "packages/lib/middle.ts": "import {Base} from './src/api'; export {Base as Middle};",
    "packages/lib/src/api.ts": "export class Base {}",
    "main.tsx": "import {Parent} from '@app/lib'; import '@app/lib/api'; class C extends Parent {}",
  });
  const api = "packages/lib/src/api.ts";
  const { value, gaps } = yield* get(graph.imports, "main.tsx");
  expect(gaps).toEqual([]);
  expect(value.map((e) => e.to)).toEqual(["packages/lib/index.ts", api]);
  expect((yield* get(graph.implementations, api + "#Base")).value[0]?.name).toBe("C");
  yield* edit({ "packages/lib/package.json": '{"name":"@app/lib","main":"./src/api.js"}' });
  expect((yield* get(graph.imports, "main.tsx")).value[0]?.to).toBe(api);
});
check("invalid inputs and malformed nested cache values fail at query boundaries", function* () {
  yield* edit({ "bad.ts": "export const n=1", "package.json": "{" });
  function* invalid(work: Effect.Effect<unknown, K.KernelError>) {
    expect(yield* Effect.flip(work)).toBeInstanceOf(K.QueryInvalidError);
  }
  for (const query of Object.values(graph)) {
    yield* invalid(query.input(null));
    yield* invalid(query.output({ value: [{ path: "bad.ts" }], gaps: [] }));
  }
  yield* invalid(graph.facts.input("../bad.ts"));
  yield* invalid(graph.implementations.input("bad.ts"));
  yield* invalid(graph.search.input(""));
  expect((yield* get(graph.packages, ".")).gaps).toHaveLength(1);
  const task = yield* Effect.forkChild(rt.run(graph.facts, "bad.ts"));
  yield* Fiber.interrupt(task);
  expect(Exit.hasInterrupts(yield* Fiber.await(task))).toBe(true);
});
check("CommonJS aliases and dynamic import namespaces link to a directory entry", function* () {
  yield* edit({
    "pkg/package.json": '{"name":"pkg","main":"lib/"}',
    "pkg/lib/index.ts": "export function foo() {}",
    "app.cjs": "const {foo: bar} = require('pkg');\nbar();",
    "app.mjs": "const ns = await import('pkg');\nns.foo();",
  });
  const { value, gaps } = yield* get(graph.references, "pkg/lib/index.ts#foo");
  expect(gaps).toEqual([]);
  expect(value).toContainEqual({ path: "app.cjs", line: 2, column: 1 });
  expect(value).toContainEqual({ path: "app.mjs", line: 2, column: 4 });
});
check("only runtime cycles include retained inline imports and self-edges", function* () {
  const barrel = "export * from './a'; export type X = number";
  yield* edit({ "a.ts": "import type {X} from './b';", "b.ts": barrel });
  expect((yield* get(graph.components, ".")).value).toEqual([["a.ts", "b.ts"]]);
  expect((yield* get(graph.runtimeComponents, ".")).value).toEqual([]);
  yield* edit({ "a.ts": "import {type X} from './b';", "self.ts": "import './self'" });
  const [edge] = (yield* get(graph.imports, "a.ts")).value;
  expect(edge).toMatchObject({ typeOnly: true, erased: false });
  expect((yield* get(graph.runtimeComponents, ".")).value).toEqual([["a.ts", "b.ts"], ["self.ts"]]);
});
check("function spans include object methods, arrows and function expressions", function* () {
  const body = "{\n" + "  run();\n".repeat(49) + "}";
  const text = `const o = { m()${body}, f: function()${body} };\nconst a = () => ${body}`;
  yield* edit({ "f.ts": text });
  const { value } = yield* get(graph.facts, "f.ts");
  const functions = value?.symbols.filter((s) => s.shape === "function");
  expect(functions?.map((s) => s.name)).toEqual(["m", "f", "a"]);
  expect(functions?.map((s) => s.lines)).toEqual([51, 51, 51]);
  expect(functions?.[0]).toMatchObject({ line: 1, column: 13 });
  expect(functions?.[2]).toMatchObject({ line: 102, column: 11 });
});
check("Static JSON tracks contents, absence and non-static loading", function* () {
  const file = "data.json";
  const src = "import data from './data.json'; export const list=data.items; list.map(f)";
  yield* edit({ "app.ts": src, [file]: '{"items":[]}' });
  const spans: string[] = [];
  const trace = K.makeJsonlTracerLayer((s) => spans.push(s.name));
  const first = yield* rt.run(graph.operations, "app.ts").pipe(Effect.provide(trace));
  expect(first.value.gaps).toEqual([]);
  expect(spans).toContain("tenet.graph.operations");
  expect((yield* get(graph.reverse, file)).value).toEqual(["app.ts"]);
  expect(first.value.value?.calls).toEqual([]);
  for (const text of ['{"items":{}}', "{", null]) {
    yield* edit({ [file]: text });
    expect((yield* get(graph.operations, "app.ts")).gaps).not.toBeEmpty();
  }
  yield* edit({ "app.ts": "export default import('./data.json')", [file]: "{}" });
  expect((yield* get(graph.operations, "app.ts")).gaps).not.toBeEmpty();
});
