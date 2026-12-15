import { expect, test } from "bun:test";
import { resolve } from "node:path";
import * as C from "../src/contracts/index.ts";
import { analyzers, standards } from "../src/packs/index.ts";
import { Effect, type Scope } from "effect";

function scenario(name: string, run: () => Effect.fn.Return<void, unknown, Scope.Scope>) {
  test(name, () => Effect.runPromise(Effect.scoped(Effect.gen(run))));
}

const root = resolve(import.meta.dir, "../../../.contracts/product");
const config = 'version = 1\n[pack]\nuse = ["universal@1"]\n[policy]\nprofile = "strict"';
const policy = ".contracts/demo/CONTRACT.md";
const implementation = "export function demo() { return 1 }";

function exampleProject(
  text: string,
  path = "src/demo.ts",
  explicit = true,
  extra: Record<string, string> = {},
) {
  const example = explicit ? `{path: ${path}, export: demo, shape: function}` : path;
  const files = {
    "tenet.toml": config,
    [policy]: contract("example: " + example),
    [path]: text,
    ...extra,
  };
  const overlay = Object.entries(files).map(([path, text]) => ({ path, text }));
  return C.openProject({ root, overlay, base: null, cache: null }, standards);
}

const inspect = Effect.fnUntraced(function* (...args: Parameters<typeof exampleProject>) {
  const project = yield* exampleProject(...args);
  const { head } = project;
  const { items } = yield* C.compile(project, "all", "mechanical");
  const item = items.find(
    (o) => o.clause === "universal@1#canonical-examples" && o.cell === "head/head",
  );
  if (!item) return yield* Effect.fail("Missing canonical obligation");
  const get: C.Analysis["read"]["get"] = (query, input) =>
    Effect.map(head.runtime.run(query, input), (trace) => trace.value);
  return yield* analyzers.inspect({ ...head, read: { get } }, item);
});

scenario("a function nomination requires the actual named runtime export", function* () {
  expect(yield* inspect(implementation)).toMatchObject({ failures: [], gap: null });
  for (const explicit of [true, false]) {
    const result = yield* inspect("export type demo = () => number", "src/demo.ts", explicit);
    expect(result.failures).toHaveLength(1);
  }
  expect(
    (yield* inspect("export type demo = number; export function other() {}")).failures,
  ).toHaveLength(1);
});

scenario(
  "canonical code must stay outside quarantine and free of hazardous operations",
  function* () {
    for (const path of ["src/unsafe/demo.ts", "src/unsafe_/demo.ts"])
      expect((yield* inspect(implementation, path)).failures).toHaveLength(1);
    expect((yield* inspect("export function demo() { return eval(input) }")).failures).toHaveLength(
      1,
    );
    expect(yield* inspect('export function demo() { return "eval(input)" }')).toMatchObject({
      failures: [],
      gap: null,
    });
  },
);

scenario("an erased export does not expose an otherwise executable local function", function* () {
  const result = yield* inspect("function demo() {} export type {demo}");
  expect(result.failures).toHaveLength(1);
});

scenario("copying a declared custom operation disqualifies a nomination", function* () {
  const result = yield* inspect(
    "export function demo(){ return native.decode(input) }",
    "src/demo.ts",
    true,
    {
      "src/unsafe/raw.ts": "// ⚠ HAZARD\nexport function raw(data){return native.decode(data)}",
      "src/api.ts": 'import {raw} from "./unsafe/raw"; export function safe(){return raw(1)}',
      "tenet.toml": `version=1
[pack]
use=["universal@1"]
[policy]
profile="strict"
[[hazard]]
id="decode"
rule="native.decode"
owner="core"
path="src/unsafe/raw.ts"
entry="src/api.ts"
reason="Legacy"
removal="Replace"
[hazard.tests]
containment=["check-containment"]
failure=["check-failure"]`,
    },
  );
  expect(result.failures).toMatchObject([{ path: "src/demo.ts" }]);
});

const hazard =
  config +
  `
[[hazard]]
id = "io"
path = "unsafe/io.ts"
entry = "read.ts"
owner = "core"
reason = "Read"
removal = "Retire"
rule = "fs-write"
tests = { containment = ["bun", "test"], failure = ["fail"] }`;

scenario("hazard tests require two complete argument vectors", function* () {
  expect((yield* C.parseConfig(hazard)).hazard[0]?.tests?.failure).toEqual(["fail"]);
  expect(yield* Effect.flip(C.parseConfig(hazard.replace('["fail"]', "[]")))).toBeInstanceOf(
    C.ContractConfigError,
  );
});

scenario("only built-in rules and qualified symbols are allowed", function* () {
  for (const rule of ["ffi", "native.decode", "@org/pkg#parse", "src/lib.ts#parse"]) {
    expect((yield* C.parseConfig(hazard.replace("fs-write", rule))).hazard[0]?.rule).toBe(rule);
  }
  for (const rule of [
    "",
    "custom",
    "eval.",
    "#symbol",
    "pkg#",
    "a..b",
    "./../io#read",
    "foo##bar",
  ]) {
    expect((yield* Effect.flip(C.parseConfig(hazard.replace("fs-write", rule)))).message).toMatch(
      /hazard.*rule/,
    );
  }
});

scenario("an unrelated hazard edit only compares the affected checks", function* () {
  const configView = (text: string) =>
    exampleProject(implementation, "src/demo.ts", true, { "tenet.toml": text });
  const before = yield* configView(hazard);
  const after = yield* configView(hazard.replace("Retire", "Retire after migration"));
  const project: C.Project = {
    ...after,
    base: before.head,
    changes: [{ kind: "edit", path: "tenet.toml" }],
  };
  const inv = yield* C.compile(project, "changed", "full");
  expect(inv.items.filter((o) => o.binding.kind === "semantic")).toHaveLength(0);
  const compared = inv.items.filter((o) => o.cell === "head/base").map((o) => o.clause);
  expect(compared).toEqual(["universal@1#hazard-containment"]);
});

scenario(
  "configuration rejects ambiguous keys, unknown standards and incomplete hazards",
  function* () {
    const hazard =
      '\n[[hazard]]\nid="io"\npath="./src/unsafe/read.ts"\nrule="io.read"\nowner="developer"\nentry="src/read.ts"\nreason="a = b # string"\nremoval="replace"';
    expect((yield* C.parseConfig(config + hazard)).hazard[0]?.path).toBe("src/unsafe/read.ts");
    for (const source of [
      "version = 1\n" + config,
      config.replace("1", "2"),
      config + "\nother = 1",
      config.replace("strict", "loose"),
      config.replace("universal", "missing"),
      config.replace("universal@1", 'universal@1", "universal@1'),
      config + hazard + hazard,
      config + hazard.replace("io.read", "typo"),
      config + hazard.replace("replace", " "),
      config + hazard.replace("./src", "../src"),
      config + hazard.split("removal")[0],
    ])
      expect((yield* Effect.flip(C.parseConfig(source))).message).toMatch(/tenet.toml/);
  },
);

function contract(extra: string) {
  return `---
id: demo
kind: function
owner: core
governs: ["src/**"]
${extra}
---
## Demo {#cleanup}`;
}
scenario("invalid replacement and example declarations fail during parsing", function* () {
  for (const extra of [
    "replaces: {cleanup: []}",
    "replaces: {cleanup: [invalid]}",
    'replaces: {other: ["prior#old"]}',
    'replaces: {cleanup: ["a#b"], cleanup: ["a#c"]}',
    "example: {path: src/a.ts, export: run, shape: object}",
    "example: {path: src/a.ts, shape: function}",
  ])
    expect(yield* Effect.flip(C.parseContract(policy, contract(extra)))).toBeInstanceOf(
      C.ContractParseError,
    );
});

scenario(
  "public aliases select the right local implementation and never override function kind",
  function* () {
    for (const [text, named, legacy] of [
      ["function real(){} export {real as demo}", true, true],
      ["function demo(){} export {demo as other}", false, true],
      ["declare function demo():void; export {demo}", false, false],
      ["export function demo():void; export function demo(){}", true, true],
      ["export type demo=string; export function other(){}", false, true],
      ["function demo(){}", false, false],
      ["export class demo {}", false, false],
      ["export const demo=1", false, false],
    ] as const) {
      const project = yield* exampleProject(text);
      const { runtime, graph, policy: current } = project.head;
      const parsed = current.contracts[0];
      const path = "src/demo.ts";
      const facts = (yield* runtime.run(graph.facts, path)).value.value;
      const file = (yield* runtime.run(graph.operations, path)).value.value;
      if (!parsed || !file) return yield* Effect.fail("Missing nomination or export origins");
      expect(C.evaluateExampleShape(parsed, facts, file)).toBe(named);
      const simple = yield* C.parseContract(policy, contract("example: " + path));
      expect(C.evaluateExampleShape(simple, facts)).toBe(legacy);
      for (const shape of ["class", "const", "type"] as const) {
        const spec = { path, export: "demo", shape };
        expect(C.evaluateExampleShape({ ...parsed, exampleSpec: spec }, facts, file)).toBe(false);
      }
    }
  },
);

scenario(
  "a sibling selection cannot omit a nomination's checks, component or native target",
  function* () {
    const project = yield* exampleProject("import './a'; " + implementation, "src/demo.ts", true, {
      [policy]: contract("example: src/demo.ts\nchecks: {cleanup: [bun, test]}"),
      "tenet.toml": config.replace('"universal@1"', '"universal@1","typescript@1"'),
      "src/a.ts": "import './demo'",
      "src/sibling.ts": "export function sibling(){}",
      "package.json": "{}",
    });
    const nomination = project.head.policy.contracts[0];
    if (!nomination) return yield* Effect.fail("Missing nomination");
    const partial = yield* C.compile(project, ["src/sibling.ts"], "mechanical");
    expect(partial.items.some((item) => item.target === "src/demo.ts")).toBe(false);
    const checks = yield* C.examplePrerequisites(project, nomination, "head/head");
    const full = yield* C.compile(project, "all", "mechanical");
    const expected = full.items.filter(
      (item) =>
        item.cell === "head/head" &&
        item.target !== "src/sibling.ts" &&
        item.clause !== "universal@1#canonical-examples",
    );
    expect(new Set(checks)).toEqual(new Set(expected));
    expect(checks.some((item) => item.scope === "component" && item.target === "src/a.ts")).toBe(
      true,
    );
    expect(checks.some((item) => item.subject === "src/demo.ts#demo")).toBe(true);
  },
);

scenario("size-only selection skips native and example prerequisites", function* () {
  const project = yield* exampleProject(implementation, "src/demo.ts", true, {
    "tenet.toml": config.replace('"universal@1"', '"universal@1","typescript@1"'),
    "package.json": "{}",
  });
  const clauses = C.CeilingRule.literals;
  const selected = yield* C.compile(project, "all", "mechanical", clauses);
  expect(new Set(selected.items.map((item) => item.clause))).toEqual(new Set(clauses));
  expect(selected.items.every((o) => o.binding.kind === "embedded" && o.side)).toBe(true);
  expect(selected.omitted).toBeUndefined();
  for (const invalid of [[], ["universal@1#typo"], ["bad"]]) {
    yield* Effect.flip(C.compile(project, "all", "mechanical", invalid));
  }
});
