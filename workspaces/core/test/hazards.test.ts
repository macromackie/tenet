import { expect, test } from "bun:test";
import { Effect, type Scope } from "effect";
import { resolve } from "node:path";
import * as C from "../src/contracts/index.ts";
import { makeJsonlTracerLayer, type SpanRecord } from "../src/kernel/index.ts";
import { SandboxService, type Prepared } from "../src/sandbox/index.ts";
import { execute } from "../src/mechanical/index.ts";
import { analyzers, standards } from "../src/packs/index.ts";

const root = resolve(import.meta.dir, "../../../.contracts/product");
function scenario(name: string, run: () => Effect.fn.Return<void, unknown, Scope.Scope>) {
  test(name, () => Effect.runPromise(Effect.scoped(Effect.gen(run))));
}

const local = ".contracts/check/CONTRACT.md";
const clause = "core#first";
const path = "src/a.ts";
const before = `---
id: core
kind: function
owner: team
governs: ["src/**"]
---
## Preserve the boundary {#first}`;
const source = { [path]: "export function broken(){ return eval(input) }" };

type Files = Record<string, string>;
function open(files: Files) {
  const overlay = Object.entries(files).map(([path, text]) => ({ path, text }));
  return C.openProject({ root, base: null, cache: null, overlay }, standards);
}

const inspect = Effect.fnUntraced(function* (base: C.View, files: Files, subject = clause) {
  const project = yield* open(files);
  const { head } = project;
  const inventory = yield* C.compile({ ...project, base }, "all", "mechanical");
  const item = inventory.items.find(
    (o) => o.clause === "universal@1#policy-authority" && o.subject === subject,
  );
  if (!item) return yield* Effect.die("Missing authority obligation");
  const get: C.Analysis["read"]["get"] = (query, input) =>
    Effect.map(head.runtime.run(query, input), (trace) => trace.value);
  const policyChanges = inventory.policyChanges ?? [];
  const ctx = { ...head, read: { get }, basePolicy: base.policy, policyChanges };
  return yield* analyzers.inspect(ctx, item);
});

scenario("retiring coverage requires the base owner and requirement", function* () {
  const base = yield* open({ ...source, [local]: before });
  const digest = yield* C.effectiveRequirement(base.head.policy, clause);
  const decision = (owner: string, from: string) => ({
    ...source,
    ".contracts/decisions.yaml": `decisions:
  - id: retire
    owner: ${owner}
    replaces: ["${clause}"]
    successor: []
    reason: Retired
    from: "${from}"`,
  });
  expect(yield* inspect(base.head, decision("team", digest))).toMatchObject({
    support: { decision: "retire", baseRequirement: digest, successors: [] },
    failures: [],
    gap: null,
  });
  for (const files of [
    decision("other", digest),
    decision("team", base.head.policy.digest),
    source,
    { ...source, [local]: before.replace("src/**", "lib/**") },
  ]) {
    const { failures } = yield* inspect(base.head, files);
    expect(failures).toMatchObject([{ path: local, severity: "error" }]);
    expect(failures[0]?.observed).toContain(path);
    expect(failures[0]?.observed).toContain("team");
  }
});

scenario("a projected guarantee cannot lose a parent or its executable check", function* () {
  const parent = ".contracts/parent/CONTRACT.md";
  const files = {
    ...source,
    [parent]: before.replace("id: core", "id: parent").replace("owner: team", "owner: platform"),
  };
  const checked = before.replace("kind:", "checks: {first: [bun, test]}\nkind:");
  const base = yield* open({
    ...files,
    [local]: checked + "\nImplements [Parent](../parent/CONTRACT.md#first).",
  });
  const { failures, support } = yield* inspect(base.head, { ...files, [local]: before });
  expect(failures).toHaveLength(1);
  expect(support).toMatchObject({
    change: { missingProjections: [clause], obsoleteChecks: [clause] },
  });
  expect(failures[0]?.observed).toContain(clause);
  expect(failures[0]?.guidance).toContain("decision");
});

scenario("literal splits lose future coverage and ambiguous revisions stay open", function* () {
  const files = { ...source, "src/b.ts": "export {}" };
  const base = yield* open({ ...files, [local]: before });
  const split = (id: string) =>
    before
      .replace("id: core", "id: " + id)
      .replace("src/**", "src/" + id + ".ts")
      .replace("kind:", 'replaces: {first: ["core#first"]}\nkind:');
  const result = yield* inspect(base.head, {
    ...files,
    [local]: split("a"),
    ".contracts/b/CONTRACT.md": split("b"),
  });
  expect(result).toMatchObject({
    failures: [{ path: local }],
    gap: null,
    support: { change: { lostSubjects: ["src/**"] }, successors: ["a#first", "b#first"] },
  });
  const revised = yield* inspect(base.head, { ...files, [local]: before + "\nOnly sometimes." });
  expect(revised.failures).toEqual([]);
  expect(revised.gap).toBeTruthy();
});

scenario("removing universal cannot remove the check on its own authority", function* () {
  const base = yield* open({ "tenet.toml": config });
  const { failures } = yield* inspect(base.head, {}, "universal@1");
  expect(failures).toMatchObject([{ path: "tenet.toml", code: "universal@1#policy-authority" }]);
});

const config = 'version=1\n[pack]\nuse=["universal@1"]\n[policy]\nprofile="strict"';

function hazard(id: string, path: string, entry: string, rule: string) {
  return `
[[hazard]]
id = "${id}"
path = "${path}"
entry = "${entry}"
owner = "team"
rule = "${rule}"
reason = "Legacy"
removal = "Replace"
[hazard.tests]
containment = ["check-containment", "${id}"]
failure = ["check-failure", "${id}"]`;
}

scenario("Rust and Python wrappers keep their declared operations private", function* () {
  const rust = hazard("ffi", "unsafe_/raw.rs", "lib.rs", "unsafe-block");
  const python = hazard("shell", "unsafe/raw.py", "api.py", "child-process");
  const files = {
    "tenet.toml": config + rust + python,
    "lib.rs": "mod unsafe_ { pub mod raw; } use crate::unsafe_::raw::run; pub fn safe() { run(); }",
    "unsafe_/raw.rs": "// ⚠ HAZARD\npub fn run(){ unsafe { call(); } }",
    "api.py": "from unsafe.raw import run as _run\ndef safe(): _run()",
    "unsafe/raw.py": "# ⚠ HAZARD\nimport os\ndef run(): os.system(cmd)",
    "other.rs": "pub fn another(){ unsafe { legacy(); } }",
    "other.py": "import subprocess as sp\nsp.run(cmd)",
  };
  const scan = (yield* scanned(files, "all"))("hazard-containment");
  if (scan?.outcome !== "violated") return yield* Effect.die("Missing copied hazards");
  const result = scan.proof.trace.value;
  expect(result.gap).toBeNull();
  expect(result.failures.map((f) => f.path).sort()).toEqual(["other.py", "other.rs"]);
});

scenario("static chains resolve while dynamic calls and bindings leave gaps", function* () {
  const project = yield* open({
    "src/clean.ts":
      "export function clean(items: readonly string[], index: number) {\n" +
      "  const item = items[index] ?? '';\n" +
      "  return Promise.resolve(item.trim().split('/')).then((parts) => parts.join('-')).catch(() => '');\n" +
      "}\n",
    "src/dynamic.ts":
      "import * as cp from 'node:child_process';\n" +
      "export function risky(k: string, getFn: () => () => void) {\n" +
      "  const exec = cp[k as keyof typeof cp];\n" +
      "  globalThis[k as keyof typeof globalThis]();\n" +
      "  getFn()();\n" +
      "  return exec;\n" +
      "}\n",
  });
  const { head } = project;
  const clean = (yield* head.runtime.run(head.graph.operations, "src/clean.ts")).value;
  expect(clean.gaps).toEqual([]);
  const risky = (yield* head.runtime.run(head.graph.operations, "src/dynamic.ts")).value;
  expect(risky.gaps.some((g) => g.includes("dynamic member binding"))).toBe(true);
  expect(risky.gaps.filter((g) => g.includes("unsupported dynamic callee")).length).toBe(2);
});

scenario("both scan modes require marked declarations without allowances", function* () {
  const files = {
    "unsafe/raw.ts": "export function raw(){}",
    "src/stray.ts": "// ⚠ HAZARD\nexport {}",
    "src/lazy.ts": 'export function lazy(){return import("./stray")}',
    "docs/shared/notes.md": "hello",
  };
  for (const mode of ["mechanical", "reshape"] satisfies C.Mode[]) {
    const result = yield* scanned(files, "all", mode);
    expect(result(mode === "reshape" ? "reshape-orphans" : "no-orphan-helpers")?.outcome).toBe(
      "holds",
    );
    const scan = result(mode === "reshape" ? "reshape-hazards" : "hazard-containment");
    if (scan?.outcome !== "violated") return yield* Effect.die("Missing structural defects");
    const { failures } = scan.proof.trace.value;
    expect(new Set(failures.map((d) => d.path))).toEqual(
      new Set(["unsafe/raw.ts", "src/stray.ts"]),
    );
    expect(failures.some((d) => d.message.includes("Missing"))).toBe(true);
  }
});

const scanned = Effect.fnUntraced(function* (
  files: Files,
  scope: C.Scope,
  mode: C.Mode = "mechanical",
) {
  const project = yield* open({ "tenet.toml": config, ...files });
  const inventory = yield* C.compile(project, scope, mode);
  const limits = { ms: 1000, bytes: 1024, memory: 1e8, processes: 4, scratch: 1024 };
  const prepared: Prepared = {
    identity: "f".repeat(64),
    run: () =>
      Effect.succeed({ end: "exit", code: 0, stdout: '{"ok":true}', stderr: "", truncated: false }),
  };
  const service = { prepare: () => Effect.succeed(prepared) };
  const job = { project, inventory, analyzers, limits, emit: () => Effect.void };
  const { results } = yield* execute(job).pipe(Effect.provideService(SandboxService, service));
  return (rule: string) => {
    const item = inventory.items.find(
      (o) => o.cell === "head/head" && o.clause.endsWith("#" + rule),
    );
    return results.find((r) => r.id === item?.id);
  };
});

scenario("canonical checks require a matching implementation and complete scope", function* () {
  const other = "src/b.ts";
  const check = Effect.fnUntraced(function* (
    code: string,
    scope: C.Scope = "all",
    shape = "function",
    sibling = "export {}",
  ) {
    const spec = `example: {path: ${other}, export: demo, shape: ${shape}}\n`;
    const files = {
      [local]: before.replace("kind:", spec + "kind:"),
      [other]: code,
      [path]: sibling,
    };
    return (yield* scanned(files, scope))("canonical-examples")?.outcome;
  });
  const alias = "function real(){} export {real as demo}";
  expect(yield* check(alias)).toBe("holds");
  expect(yield* check("declare function demo():void; export {demo}")).toBe("violated");
  expect(yield* check("export class demo{}", "all", "class")).toBe("violated");
  const oversized = "export function demo(){\n" + "\n".repeat(60) + "}";
  expect(yield* check(oversized, [path])).toBe("unverified");
  const cyclic = yield* check('import "./a"; ' + alias, "all", "function", 'import "./b"');
  expect(cyclic).toBe("violated");
});

scenario("a scan gap keeps supported graduation advice without awarding clearance", function* () {
  const files = {
    [path]: "export {}; eval(x); eval(y)",
    "b.ts": "export {}; eval(z)",
    "c.ts": "export {}; obj[key]()",
  };
  const result = (yield* scanned(files, "all", "reshape"))("reshape-graduation");
  expect(result?.outcome).toBe("unverified");
  expect(result).toMatchObject({ support: { advisories: [{ kind: "graduation" }] } });
});

scenario("unsupported FFI stays unverified and emits a clean check span", function* () {
  const spans: SpanRecord[] = [];
  const files = {
    "tenet.toml": config + hazard("native", "unsafe/raw.ts", "api.ts", "ffi"),
    "unsafe/raw.ts": "// ⚠ HAZARD\nexport function raw(){ return loadLibrary() }",
    "api.ts": 'import {raw} from "./unsafe/raw"; export function safe(){return raw()}',
  };
  const result = yield* scanned(files, "all").pipe(
    Effect.provide(makeJsonlTracerLayer((s) => spans.push(s))),
  );
  const scan = result("hazard-containment");
  expect(scan).toMatchObject({ outcome: "unverified", reason: expect.stringContaining("ffi") });
  const span = spans.find(
    (s) => s.name === "tenet.mechanical.check" && s.attributes.obligation === scan?.id,
  );
  expect(span).toMatchObject({
    status: "ok",
    errorTag: null,
    attributes: {
      check: "universal@1#hazard-containment",
      tool: "embedded",
      reused: false,
      status: "unverified",
    },
  });
});
