import { expect, test } from "bun:test";
import { Effect, type Scope } from "effect";
import { resolve } from "node:path";
import * as C from "../src/contracts/index.ts";
import { execute } from "../src/mechanical/index.ts";
import * as sandbox from "../src/sandbox/index.ts";
import { analyzers, standards } from "../src/packs/index.ts";

const root = resolve(import.meta.dir, "../../../.contracts/product");
function scenario(name: string, run: () => Effect.fn.Return<void, unknown, Scope.Scope>) {
  test(name, () => Effect.runPromise(Effect.scoped(Effect.gen(run))));
}

const path = "unsafe/raw.ts";
const entry = "api.ts";
const declaration = `version = 1
[pack]
use = ["universal@1"]
[policy]
profile = "strict"
[[hazard]]
id = "raw"
path = "${path}"
entry = "${entry}"
owner = "team"
reason = "legacy"
removal = "migrate"
rule = "eval"`;
const config = `${declaration}
[hazard.tests]
containment = ["bun", "test", "containment"]
failure = ["bun", "test", "failure"]`;
const raw = "export function raw(code: string) { return eval(code) }";
const implementation = "// ⚠ HAZARD\n" + raw;
const custom = implementation.replace("eval(code)", "native.decode(code)");
const imported = 'import {raw as run} from "./unsafe/raw"; ';
const safe = imported + "export function safe() { return run('1') }";

type Files = Record<string, string | null>;
function open(extra: Files, rule = "eval") {
  const files = {
    "tenet.toml": config.replace('"eval"', JSON.stringify(rule)),
    [path]: implementation,
    [entry]: safe,
    ...extra,
  };
  const overlay = Object.entries(files).map(([path, text]) => ({ path, text }));
  return C.openProject({ root, base: null, cache: null, overlay }, standards);
}

function containment(o: C.Obligation) {
  return o.cell === "head/head" && o.clause === "universal@1#hazard-containment";
}

const inspect = Effect.fnUntraced(function* (extra: Files = {}, rule = "eval") {
  const project = yield* open(extra, rule);
  const { items } = yield* C.compile(project, "all", "mechanical");
  const item = items.find(containment);
  if (!item) return yield* Effect.die("Missing hazard obligation");
  const { head } = project;
  const get: C.Analysis["read"]["get"] = (query, input) =>
    Effect.map(head.runtime.run(query, input), (trace) => trace.value);
  return yield* analyzers.inspect({ ...head, read: { get } }, item);
});

scenario("a private alias ignores inert text and shadowed calls", function* () {
  const other = `// eval(code)
export const text = "eval(code)";
export function local(fetch) { fetch(); obj.eval() }`;
  expect(yield* inspect({ "other.ts": other })).toMatchObject({ failures: [], gap: null });
});

scenario("allowances require a marker, focused tests and a safe entry", function* () {
  for (const extra of [
    { [path]: null },
    { [path]: raw },
    { [entry]: null },
    { "tenet.toml": declaration },
    { "unsafe_/other.ts": "export {}" },
  ])
    expect((yield* inspect(extra)).failures.length).toBeGreaterThan(0);
});

scenario("unused imports and shadowed calls cannot establish a caller", function* () {
  for (const body of ["export {}", "export function f(run){run()}", "export function f(){}"]) {
    const result = yield* inspect({ [entry]: imported + body });
    expect(result.failures.map((d) => d.path)).toContain(entry);
  }
  const result = yield* inspect({ [entry]: "export function f(){}" });
  expect(result.failures.map((d) => d.path)).toContain(entry);
});

scenario("a second caller bypasses the entry", function* () {
  const result = yield* inspect({ "other.ts": imported + "run('1')" });
  expect(result.failures.map((d) => d.path)).toEqual(["other.ts"]);
});

scenario("direct, renamed, default and wildcard exports leak the primitive", function* () {
  for (const leak of [
    "export {run}",
    "export {run as clean}",
    "export default run",
    "export const clean = run",
    'export {raw as clean} from "./unsafe/raw"',
    'export * from "./unsafe/raw"',
    'export * as clean from "./unsafe/raw"',
  ]) {
    const result = yield* inspect({ [entry]: safe + "\n" + leak });
    expect(result.failures.map((d) => d.path)).toEqual([entry]);
  }
});

scenario("barrels forward raw names and stop at safe wrappers", function* () {
  const result = yield* inspect({
    [entry]: safe + "\nexport {run as leak}",
    "mid.ts": 'export * from "./api"',
    "end.ts": 'export {leak as clean} from "./mid"',
    "legal.ts": 'export {safe} from "./mid"',
  });
  expect(result.failures.map((d) => d.path).sort()).toEqual([entry, "end.ts", "mid.ts"]);
});

scenario("both verbatim copies and rewritten wrappers violate containment", function* () {
  const result = yield* inspect({
    "copy.ts": raw,
    "other.ts": "export const wrapper = (input) => globalThis.eval(input.trim())",
    "distinct.ts": "export const send = () => fetch(url)",
  });
  expect(result.failures.map((d) => d.path).sort()).toEqual(["copy.ts", "other.ts"]);
});

scenario("removing the primitive expires its allowance", function* () {
  const result = yield* inspect({ [path]: implementation.replace("eval(code)", "fetch(code)") });
  expect(result.failures.map((d) => d.path)).toEqual([path]);
  const empty = yield* inspect({ [path]: "// ⚠ HAZARD\n// eval(code)" });
  expect(empty.failures.map((d) => d.path)).toContain(path);
});

scenario("custom rules match normalized calls and reject empty implementations", function* () {
  const result = yield* inspect(
    {
      [path]: custom,
      "copy.ts": "export function f(){ native.decode(input) }",
      "different.ts": "export function f(){ other.decode(input) }",
    },
    "native.decode",
  );
  expect(result.failures.map((d) => d.path)).toEqual(["copy.ts"]);
  const empty = { [path]: custom.replace("native.decode(code)", "code") };
  expect((yield* inspect(empty, "native.decode")).failures).toHaveLength(1);
});

scenario("unresolved calls and imports remain visible alongside leaks", function* () {
  const result = yield* inspect({
    [entry]: safe + "; export {run}; api[key]()",
    "other.ts": 'import "./absent"',
  });
  expect(result.failures.map((d) => d.path)).toContain(entry);
  expect(result.gap).toContain("dynamic callee");
  expect(result.gap).toContain("absent");
});

scenario("unknown bindings and non-source entries cannot establish an invocation", function* () {
  for (const code of [
    'import {missing} from "./unsafe/raw"; missing()',
    'import {run} from "./unsafe/raw"; run()',
  ]) {
    expect((yield* inspect({ [entry]: code })).failures.map((f) => f.path)).toContain(entry);
  }
  const other = "entry.txt";
  const result = yield* inspect({
    "tenet.toml": config.replace(entry, other),
    [entry]: null,
    [other]: "not a caller",
  });
  expect(result.failures.map((f) => f.path)).toContain(other);
});

scenario("operation kinds match across spellings", function* () {
  for (const [rule, operation, copy] of [
    ["network", "fetch(code)", "new WebSocket(url)"],
    ["child-process", "Bun.spawn(code)", "Bun.spawnSync(args)"],
    ["raw-sql", "db.query(code)", "client.execute(text)"],
    ["fs-write", "Bun.write(code, data)", "Deno.writeFile(name, contents)"],
    ["dynamic-import", "import('node:fs')", "require('node:path')"],
  ] satisfies [string, string, string][]) {
    const result = yield* inspect(
      {
        [path]: implementation.replace("eval(code)", operation),
        "copy.ts": "export function other(){" + copy + "}",
      },
      rule,
    );
    expect(result.failures.map((f) => f.path)).toEqual(["copy.ts"]);
  }
});

scenario("entries must reach the exact declared operation", function* () {
  for (const other of ["String(code)", "eval(code)", "other.decode(code)"]) {
    const result = yield* inspect(
      { [path]: implementation.replace("eval(code)", other) },
      "native.decode",
    );
    expect(result.failures).toMatchObject([{ path }]);
  }
  const version = "\nexport function version(){return 1}";
  const wrong = 'import {version} from "./unsafe/raw"; export function safe(){ return version() }';
  const result = yield* inspect({ [path]: custom + version, [entry]: wrong }, "native.decode");
  expect(result.failures).toMatchObject([{ path: entry }]);
  const nested =
    custom.replace("function raw", "function inner") + "\nexport function raw(){return inner('1')}";
  expect(yield* inspect({ [path]: nested }, "native.decode")).toMatchObject({
    failures: [],
    gap: null,
  });
  const unresolved = implementation.replace("eval(code)", "obj[key](code)");
  expect((yield* inspect({ [path]: unresolved }, "native.decode")).gap).toBeTruthy();
});

scenario("aggregates leak through barrels while type-only exports stay clean", function* () {
  for (const [aggregate, name] of [
    ["export const codecs = {decode:run}", "codecs"],
    ["export default {run}", "default"],
    ["const group={run}; export const codecs={...group}", "codecs"],
    ['import * as raw from "./unsafe/raw"; export const codecs={raw}', "codecs"],
  ] satisfies [string, string][]) {
    const result = yield* inspect({
      [entry]: safe + "\n" + aggregate,
      "middle.ts": "export {" + name + ' as api} from "./api"',
      "end.ts": 'export * as all from "./middle"',
      "types.ts": 'export type {api} from "./middle"',
    });
    expect(new Set(result.failures.map((f) => f.path))).toEqual(
      new Set([entry, "middle.ts", "end.ts"]),
    );
  }
  const namespace = yield* inspect({
    [entry]: safe + '; export * as codecs from "./unsafe/raw"',
    "mid.ts": 'export {codecs as api} from "./api"',
    "out.ts": 'import {api} from "./mid"; export const leak=api.raw',
  });
  expect(namespace.failures.map((f) => f.path)).toContain("out.ts");
  const spread = yield* inspect({ [entry]: safe + "\nexport default {...unknown}" });
  expect(spread.gap).toContain("aggregate");
});

scenario("one command needs separate evidence for each hazard role", function* () {
  const project = yield* open({ "tenet.toml": config.replace('"failure"', '"containment"') });
  const inventory = yield* C.compile(project, "all", "mechanical");
  const items = inventory.items.filter(containment);
  const limits = { ms: 1000, bytes: 1024, memory: 1e8, processes: 4, scratch: 1024 };
  const emit = () => Effect.void;
  const job = { project, analyzers, limits, emit, inventory: { ...inventory, items } };
  let calls = 0;
  const run = Effect.fnUntraced(function* (stdout: string) {
    const prepared: sandbox.Prepared = {
      identity: "a".repeat(64),
      run: () =>
        Effect.sync(() => {
          calls++;
          return { end: "exit", code: 0, stdout, stderr: "", truncated: false };
        }),
    };
    const service = { prepare: () => Effect.succeed(prepared) };
    const result = yield* execute(job).pipe(Effect.provideService(sandbox.SandboxService, service));
    return result.results[0];
  });
  expect(yield* run('{"ok":true}')).toMatchObject({
    outcome: "unverified",
    reason: expect.stringContaining("raw/failure"),
  });
  expect(calls).toBe(1);
  const partial = '{"ok":true,"tests":["raw/containment","other/failure"]}';
  expect((yield* run(partial))?.outcome).toBe("unverified");
  const malformed = '{"ok":true,"tests":["raw/containment","raw/failure"],"extra":true}';
  expect((yield* run(malformed))?.outcome).toBe("unverified");
  const complete = '{"ok":true,"tests":["raw/containment","raw/failure"]}';
  expect((yield* run(complete))?.outcome).toBe("holds");
  expect(calls).toBe(4);
  expect(yield* run(complete)).toMatchObject({ proof: { trace: { reused: true } } });
  expect(calls).toBe(4);
});

scenario("qualified rules bind imported symbols to their package or file", function* () {
  const body = implementation.replace("eval(code)", "work(code)");
  const rules = { "vendor#decode": "vendor", "lib.ts#decode": "../lib" };
  for (const [rule, origin] of Object.entries(rules)) {
    const files = {
      [path]: `import {decode as work} from "${origin}";\n${body}`,
      "lib.ts": "export function decode(){}",
      "other.ts": "export function f(){vendor.decode()}",
    };
    expect(yield* inspect(files, rule)).toMatchObject({ failures: [], gap: null });
  }
});
