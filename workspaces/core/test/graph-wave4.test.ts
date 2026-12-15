import { expect, test } from "bun:test";
import { Effect, type Scope } from "effect";
import { createGraph } from "../src/graph/index.ts";
import * as K from "../src/kernel/index.ts";
import { capture, overlay } from "../src/snapshot/index.ts";

const { base } = await Effect.runPromise(capture(import.meta.dir, null));
type Scenario = Generator<Effect.Effect<unknown, unknown, Scope.Scope>, void, never>;
function check(name: string, body: () => Scenario) {
  test(name, () => Effect.runPromise(Effect.scoped(Effect.gen(body))));
}

function* project(files: Record<string, string>, cache: K.PersistenceAdapter | null = null) {
  const rt = yield* K.createRuntime(cache, 1);
  const changes = Object.entries(files).map(([path, text]) => ({ path, text }));
  const { head } = yield* overlay({ base, head: base, changes: [] }, changes);
  const graph = yield* createGraph(head, rt);
  function* get<T extends K.Json, E>(q: K.Query<string, T, E>, key: string) {
    return (yield* rt.run(q, key)).value;
  }
  return { graph, get, rt };
}
check("A diamond releases the first ready consumer in lexical order", function* () {
  const { graph, get } = yield* project({
    "a.ts": "import './c'; import './b'",
    "b.ts": "import './d'",
    "c.ts": "import './d'",
    "d.ts": "import type {X} from './a'",
    "z.ts": "export {}",
  });
  expect(yield* get(graph.orderedComponents, ".")).toEqual({
    value: [["d.ts"], ["b.ts"], ["c.ts"], ["a.ts"], ["z.ts"]],
    gaps: [],
  });
});

check("Runtime components retain self loops and deduplicate cycles", function* () {
  const { graph, get } = yield* project({
    "s/a.ts": "import './b'; import './d'; import './e'",
    "s/b.ts": "import './a'; import './d'",
    "s/d.ts": "import './e'; import './x'",
    "s/e.ts": "import './d'",
    "s/x.ts": "import './x'",
    "s/main.ts": "import './a'",
    "other.ts": "import './missing'",
  });
  const cycles = [["s/a.ts", "s/b.ts"], ["s/d.ts", "s/e.ts"], ["s/x.ts"]];
  expect((yield* get(graph.runtimeComponents, "s")).value).toEqual(cycles);
  expect(yield* get(graph.orderedComponents, "s")).toEqual({
    value: [...cycles.reverse(), ["s/main.ts"]],
    gaps: [],
  });
  expect((yield* get(graph.orderedComponents, ".")).gaps.join()).toContain("missing");
});

check("Primitive detection respects literals, comments and shadowing", function* () {
  const { graph, get } = yield* project({
    "app.ts": `import {exec as launch} from 'node:child_process';
import * as disk from 'node:fs/promises';
// eval(code); Bun.spawn(cmd)
const text = "launch(); eval()";
function local(launch, Bun, fetch, db) { db.query(x); launch(); Bun.spawn(); fetch(); obj.eval(); }
  eval(code); new Function(code); Bun.spawn(cmd);
launch(cmd); disk.writeFile(file, data); db.exec(sql); fetch(url);
require(name); import(path); obj[key]();`,
  });
  const { value, gaps } = yield* get(graph.operations, "app.ts");
  expect(
    value?.operations.filter((op) => op.kind !== "call").map((op) => [op.kind, op.target]),
  ).toEqual([
    ["eval", "eval"],
    ["eval", "Function"],
    ["child-process", "Bun.spawn"],
    ["child-process", "child_process.exec"],
    ["fs-write", "fs.promises.writeFile"],
    ["raw-sql", "db.exec"],
    ["network", "fetch"],
    ["dynamic-import", "require"],
    ["dynamic-import", "import"],
  ]);
  expect(value?.operations.find((o) => o.kind === "eval")).toMatchObject({ line: 6, column: 3 });
  expect(gaps.join()).toMatch(/non-literal require.*non-literal import.*dynamic/u);
});

check("only real invocations resolve through aliases, namespaces and destructuring", function* () {
  const { graph, get } = yield* project({
    "unsafe/raw.ts": "export function raw() {}",
    "stale.ts": "import {raw} from './unsafe/raw'; export {raw}; function f(raw){raw()}",
    "entry.ts": `import {raw as run} from './unsafe/raw';
import * as api from './unsafe/raw';
const {raw: other} = require('./unsafe/raw');
run(); api.raw(); other();`,
  });
  const stale = (yield* get(graph.operations, "stale.ts")).value;
  expect(stale?.calls.filter((c) => c.targetPath)).toEqual([]);
  const { value } = yield* get(graph.operations, "entry.ts");
  const calls = value?.calls.filter((c) => c.targetPath);
  expect(calls?.map((c) => c.column)).toEqual([1, 8, 19]);
  const target = { path: "entry.ts", line: 4, targetPath: "unsafe/raw.ts", symbol: "raw" };
  for (const call of calls ?? []) expect(call).toMatchObject(target);
});

check("exports preserve public, local and resolved upstream names, including types", function* () {
  const { graph, get } = yield* project({
    "unsafe/raw.ts": "export function raw() {}\nexport type T = number;",
    "entry.ts": `import {raw as run} from './unsafe/raw.js';
export {run as clean};
export {raw as other, type T} from './unsafe/raw';
export * from './unsafe/raw';
export default run;`,
  });
  const direct = (yield* get(graph.operations, "unsafe/raw.ts")).value;
  expect(direct?.exports[0]).toMatchObject({
    exportedName: "raw",
    localName: "raw",
    sourcePath: null,
  });
  const { value, gaps } = yield* get(graph.operations, "entry.ts");
  expect(gaps).toEqual([]);
  expect(
    value?.exports.map((e) => [e.exportedName, e.localName, e.sourceName, e.wildcard, e.typeOnly]),
  ).toEqual([
    ["clean", "run", "raw", false, false],
    ["other", "raw", "raw", false, false],
    ["T", "T", "T", false, true],
    ["*", "*", "*", true, false],
    ["default", "run", "raw", false, false],
  ]);
  expect(new Set(value?.exports.map((e) => e.sourcePath))).toEqual(new Set(["unsafe/raw.ts"]));
});

check("Python and Rust separate real calls from inert text", function* () {
  const { graph, get } = yield* project({
    "raw.py": "def raw(): pass",
    "app.py": `from raw import raw as run
import subprocess as sp, urllib.request
def shadow(run): run()
# os.system(cmd)
text = """eval(code)"""
run(); sp.run(cmd); os.system(cmd); open(get_path(a,b), 'w'); requests.get(url)
launch = sp.run; launch(cmd); urllib.request.urlopen(url); f"{os.system(cmd)}"`,
    "raw.rs": "pub fn raw() {}",
    "lib.rs": `mod raw; pub use crate::raw::raw as run;
fn shadow(run: fn()) { run(); }
pub unsafe fn main() {
  let w = std::fs::write; w(path,data); std::fs::write::<_, _>(p,d);
  let s = r#"unsafe { fake() }"#; /* /* nested */ unsafe {} */ unsafe { run(); std::fs::write(path, data); }
}`,
  });
  for (const path of ["app.py", "lib.rs"]) {
    const { value, gaps } = yield* get(graph.operations, path);
    expect(gaps).toEqual([]);
    expect(value?.calls.filter((c) => c.targetPath)).toMatchObject([
      { targetPath: path === "app.py" ? "raw.py" : "raw.rs", symbol: "raw" },
    ]);
    const kinds = value?.operations.filter((o) => o.kind !== "call").map((o) => o.kind);
    const spawn = "child-process",
      write = "fs-write",
      net = "network",
      unsafe = "unsafe-block";
    if (path === "app.py") expect(kinds).toEqual([spawn, spawn, write, net, spawn, net, spawn]);
    else expect(kinds).toEqual([unsafe, write, write, unsafe, write]);
  }
});

check("warm operations revalidate missing targets and body-only invocation edits", function* () {
  const memos = new Map<string, K.Memo>();
  const cache: K.PersistenceAdapter = {
    load: (id) => Effect.sync(() => memos.get(id)),
    replace: (id, memo) => Effect.sync(() => void memos.set(id, memo)),
    dependents: () => Effect.succeed([]),
  };
  const entry = "import {raw} from './missing'; export {raw as clean}; ";
  function* query(body: string, exists: boolean, store: K.PersistenceAdapter | null) {
    const files: Record<string, string> = { "entry.ts": entry + body };
    if (exists) files["missing.ts"] = "export function raw() {}";
    const { graph, rt } = yield* project(files, store);
    return yield* rt.run(graph.operations, "entry.ts");
  }
  const absent = yield* query("raw()", false, cache);
  expect(absent.value.gaps.join()).toContain("missing");
  const found = yield* query("raw()", true, cache);
  expect(found.value.value?.exports[0]?.sourcePath).toBe("missing.ts");
  expect(found.value.value?.calls[0]?.targetPath).toBe("missing.ts");
  expect((yield* query("raw()", true, cache)).reused).toBe(true);
  const calls = "function f(){raw();raw()}";
  const original = yield* query(calls, true, cache);
  const shifted = yield* query("\n// before\n" + calls, true, cache);
  const ids = original.value.value?.operations.map((o) => o.id);
  expect(ids).toEqual(["entry.ts@f:call:missing.ts#raw#0", "entry.ts@f:call:missing.ts#raw#1"]);
  expect(shifted.value.value?.operations.map((o) => o.id)).toEqual(ids);
  expect(shifted.value.value?.operations[0]?.line).toBe(3);
  const stale = yield* query("void 0", true, cache);
  expect(stale.value.value?.calls).toEqual([]);
  expect(stale.value).toEqual((yield* query("void 0", true, null)).value);
});

check("cached operations reject forged kinds, foreign spans, and escaping paths", function* () {
  const { graph, get } = yield* project({
    "entry.ts": "import {raw} from './raw'; export default raw; raw();",
    "raw.ts": "export function raw() {}",
  });
  const { value } = yield* get(graph.operations, "entry.ts");
  expect(value?.operations).toHaveLength(1);
  for (const invalid of [
    { operations: [{ ...value?.operations[0], kind: "unknown" }] },
    { operations: [{ ...value?.operations[0], extra: true }] },
    { calls: [{ ...value?.calls[0], path: "another.ts" }] },
    { exports: [{ ...value?.exports[0], sourcePath: "../raw.ts" }] },
  ]) {
    expect(
      yield* Effect.flip(graph.operations.output({ value: { ...value, ...invalid }, gaps: [] })),
    ).toBeInstanceOf(K.QueryInvalidError);
  }
});

check("Computed loaders stay unverified alongside static aliases", function* () {
  const { graph, get } = yield* project({
    "raw.ts": "export function raw() {}",
    "app.ts": `import * as api from './raw'; const run = api["raw"], task = api[name];
const local = obj[k]; local(); obj[k](); globalThis[k](); getFn()();
const {spawn: launch} = Bun, indirect = eval;
export default (api.raw);
run(); task(); launch(cmd); indirect(code);`,
  });
  const { value, gaps } = yield* get(graph.operations, "app.ts");
  expect(gaps.join()).toContain("dynamic member");
  expect(gaps.filter((g) => g.includes("dynamic callee"))).toHaveLength(5);
  expect(value?.calls).toMatchObject([{ symbol: "raw", targetPath: "raw.ts" }]);
  const origin = { exportedName: "default", sourceName: "raw", sourcePath: "raw.ts" };
  expect(value?.exports[0]).toMatchObject(origin);
  expect(value?.operations.slice(-2)).toMatchObject([
    { kind: "child-process", callee: "launch", target: "Bun.spawn" },
    { kind: "eval", callee: "indirect", target: "eval" },
  ]);
});

check("closed dispatch and optional aliases preserve primitives across barrels", function* () {
  const { graph, get } = yield* project({
    "a.ts": "export {writeFile as save} from 'node:fs/promises'",
    "b.ts": "export * from './a'",
    "main.ts": `import * as api from './b';
 const fn=api?.save; fn(); const text=()=>1;
 ({text,json:api.save})[format]();
 const array=(x)=>()=>x; array(text)();
 class E extends Error {constructor(){super()}}
 match?.[1]?.trim(); env[key]?.trim(); policy.edges[owner]?.includes(x);`,
  });
  const { value, gaps } = yield* get(graph.operations, "main.ts");
  expect(gaps).toEqual([]);
  expect(value?.operations.filter((o) => o.kind === "fs-write")).toHaveLength(2);
  expect(value?.operations.some((o) => o.target === "text")).toBe(true);
});

check("aggregate exports retain each upstream member and mark open spreads", function* () {
  const { graph, get } = yield* project({
    "raw.ts": "export function decode(){}",
    "entry.ts":
      "import {decode} from './raw'; export const codecs={decode}; export default {decode}",
    "api.ts": "export {codecs,default} from './entry'; export const x={...unknown}",
  });
  const { value, gaps } = yield* get(graph.operations, "api.ts");
  expect(gaps.join()).toContain("aggregate");
  const upstream = value?.exports.filter((e) => e.sourcePath === "raw.ts");
  expect(upstream?.map((e) => e.exportedName)).toEqual(["codecs.decode", "default.decode"]);
});

check("ambient exports are erased and overloads share the runtime body", function* () {
  const { graph, get } = yield* project({
    "a.ts": `declare function demo():void; export {demo};
declare class C {} declare const x:number; export {C,x};
export function f(a:number):void; export function f(a:number){}`,
  });
  const { value } = yield* get(graph.facts, "a.ts");
  expect(value?.symbols.map((s) => s.erased)).toEqual([true, true, true, false, false]);
  const symbols = [{ ...value?.symbols[0], erased: "false" }];
  expect(
    yield* Effect.flip(graph.facts.output({ value: { ...value, symbols }, gaps: [] })),
  ).toBeInstanceOf(K.QueryInvalidError);
});

check("Private members bind lexically and dynamic calls stay unverified", function* () {
  const { graph, get } = yield* project({
    "a.ts": `export class C {
 #state=new Map(); #run(){fetch(url)}
 step(other){ this.#run(); other.#run(); return this.#state.get(key) }
 } class D { #run(){} step(){this.#run()} }`,
    "b.ts": "export class B { f(o,k){ o[k](); this.#missing();return o[k] } }",
  });
  const { value, gaps } = yield* get(graph.operations, "a.ts");
  expect(gaps).toEqual([]);
  const targets = value?.operations.map((o) => o.target);
  expect(targets).toEqual(["Map", "fetch", "#run", "#run", "#state.get", "#run"]);
  const refs = yield* get(graph.references, "a.ts#%23run");
  expect(refs.gaps).toEqual([]);
  expect(refs.value).toHaveLength(2);
  const bad = yield* get(graph.operations, "b.ts");
  expect(bad.gaps.join()).toMatch(/dynamic member.*dynamic member binding/u);
  expect(bad.gaps.join()).toContain("#missing");
});
